import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { KeycloakRole } from '../auth/roles.constants';
import { ManageableFinanceRole } from './dto/create-user.dto';

export interface NewKeycloakUser {
  username: string;
  email: string;
  firstName: string;
  lastName?: string;
  temporaryPassword: string;
}

export interface UpdateKeycloakUser {
  username: string;
  email: string;
  firstName: string;
  lastName?: string;
  enabled?: boolean;
}

export interface KeycloakUserLiveInfo {
  enabled: boolean;
  requiredActions: string[];
  roles: string[];
}

interface KeycloakRoleRep {
  id: string;
  name: string;
}

/**
 * Cliente da Admin REST API do Keycloak, autenticado com a service account
 * do client confidencial do backend (client_credentials).
 * A service account precisa dos papéis realm-management `manage-users` e `view-users`.
 */
@Injectable()
export class KeycloakAdminService {
  private readonly logger = new Logger(KeycloakAdminService.name);
  private token: { value: string; expiresAt: number } | null = null;

  constructor(private readonly config: ConfigService) {}

  get configured(): boolean {
    return !!this.clientId && !!this.clientSecret && !!this.urls;
  }

  /**
   * Consulta o estado atual do usuário no Keycloak (enabled, requiredActions e roles).
   * Retorna null caso o Keycloak não esteja configurado ou o usuário não exista lá.
   */
  async getUserInfo(id: string): Promise<KeycloakUserLiveInfo | null> {
    if (!this.configured) return null;
    try {
      const encoded = encodeURIComponent(id);
      const [userRes, rolesRes] = await Promise.all([
        this.request('GET', `/users/${encoded}`),
        this.request('GET', `/users/${encoded}/role-mappings/realm`),
      ]);
      if (!userRes.ok) return null;
      const userJson = (await userRes.json()) as {
        enabled?: boolean;
        requiredActions?: string[];
      };
      const rolesJson = rolesRes.ok
        ? ((await rolesRes.json()) as KeycloakRoleRep[])
        : [];
      return {
        enabled: userJson.enabled ?? true,
        requiredActions: Array.isArray(userJson.requiredActions) ? userJson.requiredActions : [],
        roles: rolesJson.map((r) => r.name),
      };
    } catch (err) {
      this.logger.warn(`Não foi possível consultar usuário ${id} no Keycloak: ${(err as Error).message}`);
      return null;
    }
  }

  /**
   * Cria o usuário com senha temporária (troca obrigatória no primeiro login)
   * e atribui os papéis de realm. Se atribuir os papéis falhar, apaga o usuário
   * criado para não deixar conta pela metade. Retorna o id (sub) do Keycloak.
   */
  async createUser(user: NewKeycloakUser, realmRoles: string[]): Promise<string> {
    const res = await this.request('POST', '/users', {
      username: user.username,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName ?? '',
      enabled: true,
      emailVerified: false,
      requiredActions: ['UPDATE_PASSWORD'],
      credentials: [{ type: 'password', value: user.temporaryPassword, temporary: true }],
    });

    if (res.status === 409) {
      throw new ConflictException('Já existe um usuário com este e-mail.');
    }
    if (res.status === 400) {
      const body = (await res.json().catch(() => ({}))) as { errorMessage?: string; error_description?: string };
      throw new BadRequestException(body.errorMessage ?? body.error_description ?? 'Dados recusados pelo Keycloak.');
    }
    await this.ensureOk(res, 'criar usuário');

    const id = res.headers.get('location')?.split('/').pop();
    if (!id) throw new ServiceUnavailableException('O Keycloak não devolveu o id do usuário criado.');

    try {
      await this.assignRealmRoles(id, realmRoles);
    } catch (err) {
      await this.deleteUser(id).catch((e) => this.logger.error(`Falha ao desfazer usuário ${id}: ${(e as Error).message}`));
      throw err;
    }
    return id;
  }

  /**
   * Atualiza os dados cadastrais (nome, sobrenome, e-mail, status) e sincroniza o papel
   * (`ROLE_FINANCE_USER` vs `ROLE_FINANCE_ADMIN`) do usuário no Keycloak.
   */
  async updateUser(
    id: string,
    user: UpdateKeycloakUser,
    role?: ManageableFinanceRole,
  ): Promise<void> {
    const encoded = encodeURIComponent(id);
    const getRes = await this.request('GET', `/users/${encoded}`);
    if (getRes.status === 404) {
      throw new NotFoundException('Usuário não encontrado no Keycloak.');
    }
    await this.ensureOk(getRes, 'consultar usuário');
    const current = (await getRes.json()) as Record<string, unknown>;

    const res = await this.request('PUT', `/users/${encoded}`, {
      ...current,
      username: user.username,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName ?? '',
      ...(user.enabled !== undefined ? { enabled: user.enabled } : {}),
    });

    if (res.status === 409) {
      throw new ConflictException('Já existe outro usuário com este e-mail no Keycloak.');
    }
    if (res.status === 400) {
      const body = (await res.json().catch(() => ({}))) as { errorMessage?: string; error_description?: string };
      throw new BadRequestException(body.errorMessage ?? body.error_description ?? 'Dados recusados pelo Keycloak.');
    }
    await this.ensureOk(res, 'atualizar usuário');

    if (role) {
      await this.syncFinanceRole(id, role);
    }
  }

  /** Ativa ou desativa a conta do usuário no Keycloak. */
  async setUserEnabled(id: string, enabled: boolean): Promise<void> {
    const encoded = encodeURIComponent(id);
    const getRes = await this.request('GET', `/users/${encoded}`);
    if (getRes.status === 404) {
      throw new NotFoundException('Usuário não encontrado no Keycloak.');
    }
    await this.ensureOk(getRes, 'consultar usuário');
    const current = (await getRes.json()) as Record<string, unknown>;

    const res = await this.request('PUT', `/users/${encoded}`, {
      ...current,
      enabled,
    });
    await this.ensureOk(res, enabled ? 'ativar usuário' : 'desativar usuário');
  }

  /** Define uma nova senha temporária no Keycloak (exige troca no próximo login). */
  async resetTemporaryPassword(id: string, temporaryPassword: string): Promise<void> {
    const encoded = encodeURIComponent(id);
    const res = await this.request('PUT', `/users/${encoded}/reset-password`, {
      type: 'password',
      value: temporaryPassword,
      temporary: true,
    });
    if (res.status === 404) {
      throw new NotFoundException('Usuário não encontrado no Keycloak.');
    }
    if (res.status === 400) {
      const body = (await res.json().catch(() => ({}))) as { errorMessage?: string; error_description?: string };
      throw new BadRequestException(body.errorMessage ?? body.error_description ?? 'Senha recusada pela política do Keycloak.');
    }
    await this.ensureOk(res, 'redefinir senha temporária');
  }

  async deleteUser(id: string): Promise<void> {
    const res = await this.request('DELETE', `/users/${encodeURIComponent(id)}`);
    if (res.status !== 404) await this.ensureOk(res, 'apagar usuário');
  }

  /**
   * Usa a lista de papéis "disponíveis para o usuário" (exige só view-users),
   * em vez de /roles/{nome}, que exigiria view-realm.
   */
  private async assignRealmRoles(userId: string, names: string[]) {
    if (!names.length) return;
    const path = `/users/${encodeURIComponent(userId)}/role-mappings/realm`;
    const [assignedRes, availableRes] = await Promise.all([
      this.request('GET', path),
      this.request('GET', `${path}/available`),
    ]);
    await this.ensureOk(assignedRes, 'listar papéis atuais');
    await this.ensureOk(availableRes, 'listar papéis disponíveis');

    const assigned = (await assignedRes.json()) as KeycloakRoleRep[];
    const available = (await availableRes.json()) as KeycloakRoleRep[];
    const assignedNames = new Set(assigned.map((r) => r.name));

    const toAssign = names.filter((n) => !assignedNames.has(n));
    if (!toAssign.length) return;

    const roles = toAssign.map((name) => available.find((r) => r.name === name));
    const missing = toAssign.filter((_, i) => !roles[i]);
    if (missing.length) {
      throw new ServiceUnavailableException(`Papéis não encontrados no Keycloak: ${missing.join(', ')}`);
    }
    const res = await this.request('POST', path, roles.map((r) => ({ id: r!.id, name: r!.name })));
    await this.ensureOk(res, 'atribuir papéis');
  }

  private async syncFinanceRole(userId: string, desiredRole: ManageableFinanceRole) {
    const path = `/users/${encodeURIComponent(userId)}/role-mappings/realm`;
    const assignedRes = await this.request('GET', path);
    await this.ensureOk(assignedRes, 'listar papéis atuais');
    const assigned = (await assignedRes.json()) as KeycloakRoleRep[];

    // Garante sempre ROLE_USER + ROLE_FINANCE_USER
    const baseRoles: string[] = [KeycloakRole.USER, KeycloakRole.FINANCE_USER];
    if (desiredRole === KeycloakRole.FINANCE_ADMIN) {
      baseRoles.push(KeycloakRole.FINANCE_ADMIN);
    }
    await this.assignRealmRoles(userId, baseRoles);

    // Se mudou para usuário padrão, remove ROLE_FINANCE_ADMIN caso o usuário o tivesse
    if (desiredRole === KeycloakRole.FINANCE_USER) {
      const adminRole = assigned.find((r) => r.name === KeycloakRole.FINANCE_ADMIN);
      if (adminRole) {
        const delRes = await this.request('DELETE', path, [{ id: adminRole.id, name: adminRole.name }]);
        await this.ensureOk(delRes, 'remover papel de administrador');
      }
    }
  }

  // ---------------------------------------------------------------------------
  // HTTP
  // ---------------------------------------------------------------------------

  private async request(method: string, path: string, body?: unknown, retry = true): Promise<Response> {
    const urls = this.requireConfig();
    const res = await fetch(`${urls.admin}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${await this.accessToken()}`,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    if (res.status === 401 && retry) {
      this.token = null;
      return this.request(method, path, body, false);
    }
    return res;
  }

  private async accessToken(): Promise<string> {
    if (this.token && Date.now() < this.token.expiresAt) return this.token.value;
    const urls = this.requireConfig();
    const res = await fetch(urls.token, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: this.clientId!,
        client_secret: this.clientSecret!,
      }),
    });
    if (!res.ok) {
      this.logger.error(`Keycloak recusou o client_credentials (${res.status}): ${await res.text()}`);
      throw new ServiceUnavailableException('Não foi possível autenticar o backend no Keycloak.');
    }
    const json = (await res.json()) as { access_token: string; expires_in: number };
    this.token = { value: json.access_token, expiresAt: Date.now() + (json.expires_in - 30) * 1000 };
    return json.access_token;
  }

  private async ensureOk(res: Response, action: string) {
    if (res.ok) return;
    const detail = await res.text().catch(() => '');
    this.logger.error(`Keycloak falhou ao ${action} (${res.status}): ${detail}`);
    if (res.status === 403) {
      throw new ServiceUnavailableException(
        'O backend não tem permissão para gerenciar usuários no Keycloak (manage-users / view-users).',
      );
    }
    throw new ServiceUnavailableException(`O Keycloak falhou ao ${action}.`);
  }

  private requireConfig() {
    const urls = this.urls;
    if (!this.clientId || !this.clientSecret || !urls) {
      throw new ServiceUnavailableException(
        'Gerenciamento de usuários não configurado (KEYCLOAK_ADMIN_CLIENT_ID / KEYCLOAK_ADMIN_CLIENT_SECRET).',
      );
    }
    return urls;
  }

  private get clientId() {
    return this.config.get<string>('KEYCLOAK_ADMIN_CLIENT_ID');
  }

  private get clientSecret() {
    return this.config.get<string>('KEYCLOAK_ADMIN_CLIENT_SECRET');
  }

  /** Deriva as URLs do issuer: http://host/auth/realms/<realm> → /auth/admin/realms/<realm>. */
  private get urls(): { token: string; admin: string } | null {
    const issuer = this.config.get<string>('KEYCLOAK_ISSUER_URI', '').replace(/\/$/, '');
    const match = /^(.*)\/realms\/([^/]+)$/.exec(issuer);
    if (!match) return null;
    const [, base, realm] = match;
    return {
      token: `${issuer}/protocol/openid-connect/token`,
      admin: `${base}/admin/realms/${realm}`,
    };
  }
}
