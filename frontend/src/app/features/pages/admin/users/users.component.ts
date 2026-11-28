import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule, NgForm } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { AdminUsersService } from '../../../../core/services/admin-users/admin-users.service';
import {
  AdminUser,
  CreateAdminUserDto,
  ManageableFinanceRole,
  UpdateAdminUserDto,
} from '../../../../shared/model/types/admin-user.model';
import { ConfirmModalComponent } from '../../../../shared/components/general/confirm-modal/confirm-modal.component';
import { I18N } from '../../../../core/i18n/i18n.pipes';
import { t } from '../../../../core/i18n/i18n';

// Sem caracteres ambíguos (0/O, 1/l/I) para facilitar repassar a senha
const PASSWORD_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';

interface CreatedCredentials {
  nome: string;
  username: string;
  senha: string;
  isReset?: boolean;
}

type StatusFilter = 'ALL' | 'ACTIVE' | 'INACTIVE' | 'ADMIN';

/**
 * Admin → Usuários (só ROLE_FINANCE_ADMIN): CRUD completo de contas no Keycloak + banco.
 */
@Component({
  selector: 'app-admin-users',
  standalone: true,
  imports: [...I18N, CommonModule, FormsModule, RouterModule, ConfirmModalComponent],
  templateUrl: './users.component.html',
  styleUrl: './users.component.css',
})
export class UsersComponent implements OnInit {
  private readonly service = inject(AdminUsersService);

  readonly users = signal<AdminUser[]>([]);
  readonly roles = signal<string[]>([]);
  readonly configured = signal(true);
  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly error = signal<string | null>(null);
  readonly successNotice = signal<string | null>(null);
  readonly created = signal<CreatedCredentials | null>(null);
  readonly copied = signal(false);
  readonly showPassword = signal(false);

  // Busca e filtros na lista
  readonly searchQuery = signal('');
  readonly statusFilter = signal<StatusFilter>('ALL');

  // Modo de edição no formulário principal
  readonly editingUserId = signal<string | null>(null);

  // Modal de Redefinir Senha Temporária
  readonly resetTargetUser = signal<AdminUser | null>(null);
  readonly resetPasswordValue = signal('');
  readonly showResetPassword = signal(false);
  readonly savingReset = signal(false);
  readonly resetSubmitted = signal(false);

  // Modal de Confirmação de Exclusão
  readonly userToDelete = signal<AdminUser | null>(null);
  readonly deleting = signal(false);

  // Operação rápida de ativar/desativar
  readonly togglingUserId = signal<string | null>(null);

  form: CreateAdminUserDto & { ativo: boolean } = this.emptyForm();
  submitted = false;

  readonly totalCount = computed(() => this.users().length);
  readonly activeCount = computed(() => this.users().filter((u) => u.ativo).length);
  readonly inactiveCount = computed(() => this.users().filter((u) => !u.ativo).length);
  readonly adminCount = computed(
    () => this.users().filter((u) => u.role === 'ROLE_FINANCE_ADMIN').length,
  );

  readonly filteredUsers = computed(() => {
    const q = this.searchQuery().trim().toLowerCase();
    const filter = this.statusFilter();

    return this.users().filter((u) => {
      if (filter === 'ACTIVE' && !u.ativo) return false;
      if (filter === 'INACTIVE' && u.ativo) return false;
      if (filter === 'ADMIN' && u.role !== 'ROLE_FINANCE_ADMIN') return false;

      if (!q) return true;
      const full = this.fullName(u).toLowerCase();
      return (
        full.includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.username.toLowerCase().includes(q)
      );
    });
  });

  ngOnInit(): void {
    this.load();
  }

  generatePassword(forReset = false): void {
    const bytes = new Uint32Array(12);
    let password = '';
    // Garante ao menos uma minúscula, uma maiúscula e um número
    do {
      crypto.getRandomValues(bytes);
      password = Array.from(bytes, (b) => PASSWORD_CHARS[b % PASSWORD_CHARS.length]).join('');
    } while (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/\d/.test(password));

    if (forReset) {
      this.resetPasswordValue.set(password);
      this.showResetPassword.set(true);
    } else {
      this.form.senhaTemporaria = password;
      this.showPassword.set(true);
    }
  }

  startEdit(user: AdminUser): void {
    this.editingUserId.set(user.id);
    this.error.set(null);
    this.successNotice.set(null);
    this.submitted = false;
    this.form = {
      nome: user.nome,
      sobrenome: user.sobrenome ?? '',
      email: user.email,
      senhaTemporaria: '',
      role: user.role ?? 'ROLE_FINANCE_USER',
      ativo: user.ativo,
    };
  }

  cancelEdit(ngForm?: NgForm): void {
    this.editingUserId.set(null);
    this.form = this.emptyForm();
    this.submitted = false;
    this.showPassword.set(false);
    this.error.set(null);
    ngForm?.resetForm(this.form);
  }

  submit(ngForm: NgForm): void {
    this.submitted = true;
    const isEditing = !!this.editingUserId();

    if (!this.form.nome?.trim() || !this.form.email?.trim()) return;
    if (!isEditing && (!this.form.senhaTemporaria || this.form.senhaTemporaria.length < 8)) return;
    if (ngForm.invalid || this.saving()) return;

    this.saving.set(true);
    this.error.set(null);
    this.successNotice.set(null);

    if (isEditing) {
      const id = this.editingUserId()!;
      const dto: UpdateAdminUserDto = {
        nome: this.form.nome.trim(),
        sobrenome: this.form.sobrenome?.trim() || undefined,
        email: this.form.email.trim().toLowerCase(),
        role: this.form.role,
        ativo: this.form.ativo,
      };

      this.service.update(id, dto).subscribe({
        next: (updated) => {
          this.saving.set(false);
          this.users.update((list) => list.map((u) => (u.id === id ? updated : u)));
          this.successNotice.set(t('Usuário atualizado com sucesso!'));
          this.cancelEdit(ngForm);
        },
        error: (err: HttpErrorResponse) => {
          this.saving.set(false);
          this.error.set(this.messageOf(err));
        },
      });
      return;
    }

    const dto: CreateAdminUserDto = {
      nome: this.form.nome.trim(),
      sobrenome: this.form.sobrenome?.trim() || undefined,
      email: this.form.email.trim().toLowerCase(),
      senhaTemporaria: this.form.senhaTemporaria,
      role: this.form.role,
    };

    this.service.create(dto).subscribe({
      next: (user) => {
        this.saving.set(false);
        this.created.set({
          nome: user.nome,
          username: user.username,
          senha: dto.senhaTemporaria,
          isReset: false,
        });
        this.copied.set(false);
        this.users.update((list) => [user, ...list]);
        this.form = this.emptyForm();
        this.submitted = false;
        this.showPassword.set(false);
        ngForm.resetForm(this.form);
      },
      error: (err: HttpErrorResponse) => {
        this.saving.set(false);
        this.error.set(this.messageOf(err));
      },
    });
  }

  toggleStatus(user: AdminUser): void {
    if (this.togglingUserId()) return;
    this.togglingUserId.set(user.id);
    this.error.set(null);
    this.successNotice.set(null);

    this.service.setStatus(user.id, !user.ativo).subscribe({
      next: (updated) => {
        this.togglingUserId.set(null);
        this.users.update((list) => list.map((u) => (u.id === user.id ? updated : u)));
        if (this.editingUserId() === user.id) {
          this.form.ativo = updated.ativo;
        }
        this.successNotice.set(
          updated.ativo ? t('Usuário ativado com sucesso!') : t('Usuário desativado com sucesso!'),
        );
      },
      error: (err: HttpErrorResponse) => {
        this.togglingUserId.set(null);
        this.error.set(this.messageOf(err));
      },
    });
  }

  openResetPasswordModal(user: AdminUser): void {
    this.resetTargetUser.set(user);
    this.resetPasswordValue.set('');
    this.showResetPassword.set(false);
    this.resetSubmitted.set(false);
    this.generatePassword(true);
  }

  closeResetPasswordModal(): void {
    this.resetTargetUser.set(null);
    this.resetPasswordValue.set('');
    this.savingReset.set(false);
    this.resetSubmitted.set(false);
  }

  confirmResetPassword(): void {
    this.resetSubmitted.set(true);
    const target = this.resetTargetUser();
    const senha = this.resetPasswordValue();
    if (!target || !senha || senha.length < 8 || this.savingReset()) return;

    this.savingReset.set(true);
    this.error.set(null);
    this.successNotice.set(null);

    this.service.resetPassword(target.id, senha).subscribe({
      next: (updated) => {
        this.savingReset.set(false);
        this.users.update((list) => list.map((u) => (u.id === target.id ? updated : u)));
        this.created.set({
          nome: updated.nome,
          username: updated.username,
          senha,
          isReset: true,
        });
        this.copied.set(false);
        this.closeResetPasswordModal();
      },
      error: (err: HttpErrorResponse) => {
        this.savingReset.set(false);
        this.error.set(this.messageOf(err));
        this.closeResetPasswordModal();
      },
    });
  }

  openDeleteModal(user: AdminUser): void {
    this.userToDelete.set(user);
  }

  confirmDelete(): void {
    const target = this.userToDelete();
    if (!target || this.deleting()) return;

    this.deleting.set(true);
    this.error.set(null);
    this.successNotice.set(null);

    this.service.delete(target.id).subscribe({
      next: () => {
        this.deleting.set(false);
        this.userToDelete.set(null);
        this.users.update((list) => list.filter((u) => u.id !== target.id));
        if (this.editingUserId() === target.id) {
          this.cancelEdit();
        }
        this.successNotice.set(t('Usuário excluído com sucesso!'));
      },
      error: (err: HttpErrorResponse) => {
        this.deleting.set(false);
        this.userToDelete.set(null);
        this.error.set(this.messageOf(err));
      },
    });
  }

  async copyCredentials(): Promise<void> {
    const c = this.created();
    if (!c) return;
    const text = t(
      'Acesso ao Blue Fox Finance\nLogin (e-mail): {login}\nSenha temporária: {senha}\n(no primeiro acesso você vai definir uma nova senha)',
      { login: c.username, senha: c.senha },
    );
    try {
      await navigator.clipboard.writeText(text);
      this.copied.set(true);
    } catch {
      this.copied.set(false);
    }
  }

  fullName(u: AdminUser): string {
    return [u.nome, u.sobrenome].filter(Boolean).join(' ');
  }

  setRole(role: ManageableFinanceRole): void {
    this.form.role = role;
  }

  load(): void {
    this.loading.set(true);
    this.service.list().subscribe({
      next: (res) => {
        this.users.set(res.users);
        this.roles.set(res.roles);
        this.configured.set(res.configured);
        this.loading.set(false);
      },
      error: (err: HttpErrorResponse) => {
        this.loading.set(false);
        this.error.set(this.messageOf(err));
      },
    });
  }

  private messageOf(err: HttpErrorResponse): string {
    if (err.status === 403) return t('Você não tem permissão para gerenciar usuários.');
    const message = err.error?.message;
    if (Array.isArray(message)) return message.join('; ');
    return typeof message === 'string' ? message : t('Não foi possível concluir. Tente de novo.');
  }

  private emptyForm(): CreateAdminUserDto & { ativo: boolean } {
    return {
      nome: '',
      sobrenome: '',
      email: '',
      senhaTemporaria: '',
      role: 'ROLE_FINANCE_USER',
      ativo: true,
    };
  }
}
