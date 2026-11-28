import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { KeycloakRole, NEW_USER_ROLES } from '../auth/roles.constants';
import { KeycloakAdminService } from './keycloak-admin.service';
import {
  CreateUserDto,
  ManageableFinanceRole,
  ResetUserPasswordDto,
  SetUserStatusDto,
  UpdateUserDto,
} from './dto/create-user.dto';

const USER_SELECT = {
  id: true,
  keycloakId: true,
  username: true,
  email: true,
  nome: true,
  sobrenome: true,
  createdAt: true,
} satisfies Prisma.UsuarioSelect;

type BaseUsuario = Prisma.UsuarioGetPayload<{ select: typeof USER_SELECT }>;

export interface AdminUserView extends BaseUsuario {
  ativo: boolean;
  role: ManageableFinanceRole;
  roles: string[];
  trocaSenhaPendente: boolean;
}

/** CRUD completo de usuários pela tela de administração: Keycloak + registro no banco. */
@Injectable()
export class UsersService {
  private readonly logger = new Logger(UsersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly keycloak: KeycloakAdminService,
  ) {}

  get configured() {
    return this.keycloak.configured;
  }

  async findAll(): Promise<AdminUserView[]> {
    const users = await this.prisma.usuario.findMany({
      select: USER_SELECT,
      orderBy: { createdAt: 'desc' },
    });

    return Promise.all(users.map((u) => this.enrichWithKeycloak(u)));
  }

  async findOne(id: string): Promise<AdminUserView> {
    const user = await this.findBaseUser(id);
    return this.enrichWithKeycloak(user);
  }

  /**
   * Cria no Keycloak (com o papel escolhido + ROLE_USER) e registra no banco.
   * Se o registro falhar, apaga a conta do Keycloak.
   */
  async create(adminId: string, dto: CreateUserDto): Promise<AdminUserView> {
    const username = dto.email;
    const chosenRole: ManageableFinanceRole = dto.role ?? KeycloakRole.FINANCE_USER;
    const rolesToAssign =
      chosenRole === KeycloakRole.FINANCE_ADMIN
        ? [...NEW_USER_ROLES, KeycloakRole.FINANCE_ADMIN]
        : [...NEW_USER_ROLES];

    const keycloakId = await this.keycloak.createUser(
      {
        username,
        email: dto.email,
        firstName: dto.nome,
        lastName: dto.sobrenome,
        temporaryPassword: dto.senhaTemporaria,
      },
      rolesToAssign,
    );

    try {
      const user = await this.prisma.usuario.create({
        data: {
          keycloakId,
          username,
          email: dto.email,
          nome: dto.nome,
          sobrenome: dto.sobrenome || null,
          criadoPor: adminId,
        },
        select: USER_SELECT,
      });
      this.logger.log(`Usuário ${keycloakId} (${chosenRole}) criado pelo admin ${adminId}`);
      return {
        ...user,
        ativo: true,
        role: chosenRole,
        roles: rolesToAssign,
        trocaSenhaPendente: true,
      };
    } catch (err) {
      await this.keycloak
        .deleteUser(keycloakId)
        .catch((e) => this.logger.error(`Falha ao desfazer usuário ${keycloakId}: ${(e as Error).message}`));
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictException('Já existe um usuário com este e-mail.');
      }
      throw err;
    }
  }

  /**
   * Atualiza nome, sobrenome, e-mail, papel (`ROLE_FINANCE_USER` | `ROLE_FINANCE_ADMIN`)
   * e status (`ativo`) no Keycloak e no banco.
   */
  async update(adminId: string, id: string, dto: UpdateUserDto): Promise<AdminUserView> {
    const existing = await this.findBaseUser(id);

    if (existing.keycloakId === adminId) {
      if (dto.ativo === false) {
        throw new BadRequestException('Você não pode desativar a sua própria conta.');
      }
      if (dto.role === KeycloakRole.FINANCE_USER) {
        throw new BadRequestException('Você não pode remover o seu próprio papel de administrador.');
      }
    }

    const emailConflict = await this.prisma.usuario.findFirst({
      where: {
        id: { not: id },
        OR: [{ email: dto.email }, { username: dto.email }],
      },
    });
    if (emailConflict) {
      throw new ConflictException('Já existe outro usuário cadastrado com este e-mail.');
    }

    await this.keycloak.updateUser(
      existing.keycloakId,
      {
        username: dto.email,
        email: dto.email,
        firstName: dto.nome,
        lastName: dto.sobrenome,
        enabled: dto.ativo,
      },
      dto.role,
    );

    const updated = await this.prisma.usuario.update({
      where: { id },
      data: {
        username: dto.email,
        email: dto.email,
        nome: dto.nome,
        sobrenome: dto.sobrenome || null,
      },
      select: USER_SELECT,
    });

    this.logger.log(`Usuário ${existing.keycloakId} atualizado pelo admin ${adminId}`);
    return this.enrichWithKeycloak(updated, {
      ativo: dto.ativo,
      role: dto.role,
    });
  }

  /** Ativa ou desativa a conta do usuário no Keycloak. */
  async setStatus(adminId: string, id: string, dto: SetUserStatusDto): Promise<AdminUserView> {
    const existing = await this.findBaseUser(id);
    if (existing.keycloakId === adminId && !dto.ativo) {
      throw new BadRequestException('Você não pode desativar a sua própria conta.');
    }

    await this.keycloak.setUserEnabled(existing.keycloakId, dto.ativo);
    this.logger.log(
      `Usuário ${existing.keycloakId} ${dto.ativo ? 'ativado' : 'desativado'} pelo admin ${adminId}`,
    );
    return this.enrichWithKeycloak(existing, { ativo: dto.ativo });
  }

  /** Redefine a senha temporária do usuário no Keycloak (exige troca no próximo login). */
  async resetPassword(adminId: string, id: string, dto: ResetUserPasswordDto): Promise<AdminUserView> {
    const existing = await this.findBaseUser(id);
    await this.keycloak.resetTemporaryPassword(existing.keycloakId, dto.senhaTemporaria);
    this.logger.log(`Senha temporária do usuário ${existing.keycloakId} redefinida pelo admin ${adminId}`);
    return this.enrichWithKeycloak(existing, { trocaSenhaPendente: true });
  }

  /** Remove o usuário do Keycloak e da tabela `Usuario`. */
  async remove(adminId: string, id: string): Promise<{ deleted: true; id: string }> {
    const existing = await this.findBaseUser(id);
    if (existing.keycloakId === adminId) {
      throw new BadRequestException('Você não pode excluir a sua própria conta.');
    }

    if (this.keycloak.configured) {
      await this.keycloak.deleteUser(existing.keycloakId);
    }

    await this.prisma.usuario.delete({ where: { id } });
    this.logger.log(`Usuário ${existing.keycloakId} excluído pelo admin ${adminId}`);
    return { deleted: true, id };
  }

  private async findBaseUser(id: string): Promise<BaseUsuario> {
    const user = await this.prisma.usuario.findUnique({
      where: { id },
      select: USER_SELECT,
    });
    if (!user) {
      throw new NotFoundException(`Usuário com ID ${id} não encontrado.`);
    }
    return user;
  }

  private async enrichWithKeycloak(
    user: BaseUsuario,
    overrides?: { ativo?: boolean; role?: ManageableFinanceRole; trocaSenhaPendente?: boolean },
  ): Promise<AdminUserView> {
    const live = await this.keycloak.getUserInfo(user.keycloakId);
    const roles = live?.roles.length ? live.roles : [...NEW_USER_ROLES];
    const isAdmin =
      overrides?.role !== undefined
        ? overrides.role === KeycloakRole.FINANCE_ADMIN
        : roles.includes(KeycloakRole.FINANCE_ADMIN) || roles.includes(KeycloakRole.ADMIN);
    const role: ManageableFinanceRole = isAdmin
      ? KeycloakRole.FINANCE_ADMIN
      : KeycloakRole.FINANCE_USER;

    return {
      ...user,
      ativo: overrides?.ativo ?? live?.enabled ?? true,
      role,
      roles,
      trocaSenhaPendente:
        overrides?.trocaSenhaPendente ??
        (live?.requiredActions.includes('UPDATE_PASSWORD') ?? false),
    };
  }
}
