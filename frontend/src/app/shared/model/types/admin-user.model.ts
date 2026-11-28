export type ManageableFinanceRole = 'ROLE_FINANCE_USER' | 'ROLE_FINANCE_ADMIN';

/** Usuário gerenciado pela tela Admin → Usuários (Keycloak + banco do Finance). */
export interface AdminUser {
  id: string;
  keycloakId: string;
  username: string;
  email: string;
  nome: string;
  sobrenome: string | null;
  createdAt: string;
  ativo: boolean;
  role: ManageableFinanceRole;
  roles: string[];
  trocaSenhaPendente?: boolean;
}

/** GET /admin/users */
export interface AdminUsersResponse {
  /** false quando o backend não tem as credenciais do Keycloak configuradas */
  configured: boolean;
  /** Papéis padrão que todo usuário criado recebe */
  roles: string[];
  /** Papéis gerenciáveis na tela */
  availableRoles?: ManageableFinanceRole[];
  users: AdminUser[];
}

export interface CreateAdminUserDto {
  nome: string;
  sobrenome?: string;
  /** Também é o login */
  email: string;
  senhaTemporaria: string;
  role?: ManageableFinanceRole;
}

export interface UpdateAdminUserDto {
  nome: string;
  sobrenome?: string;
  email: string;
  role?: ManageableFinanceRole;
  ativo?: boolean;
}
