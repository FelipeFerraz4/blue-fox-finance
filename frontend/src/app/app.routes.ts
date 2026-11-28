import { Routes } from '@angular/router';
import { authGuard } from './core/guards/auth.guard';
import { FINANCE_ACCESS_ROLES, KeycloakRole } from './core/services/auth/roles.constants';
import { preferredLanguage } from './core/services/translation/translation.service';
import { HomeComponent } from './features/pages/main/home/home.component';
import { AboutComponent } from './features/pages/main/about/about.component';
import { UpdatesComponent } from './features/pages/main/updates/updates.component';
import { NotFoundComponent } from './features/pages/main/not-found/not-found.component';

/** Páginas públicas, montadas em /pt e /en (como no Blue Fox Global Group). */
const publicPages: Routes = [
  {
    path: '',
    data: { seo: 'home' },
    component: HomeComponent,
  },
  {
    path: 'about',
    data: { seo: 'about' },
    component: AboutComponent,
  },
  {
    path: 'updates',
    data: { seo: 'updates' },
    component: UpdatesComponent,
  },
];

export const routes: Routes = [
  // 1. Páginas públicas por idioma. Sem idioma na URL, vai para o salvo ou o do navegador
  { path: 'pt', children: publicPages },
  { path: 'en', children: publicPages },
  { path: '', pathMatch: 'full', redirectTo: () => `/${preferredLanguage()}` },
  { path: 'home', pathMatch: 'full', redirectTo: () => `/${preferredLanguage()}` },
  { path: 'about', pathMatch: 'full', redirectTo: () => `/${preferredLanguage()}/about` },
  { path: 'updates', pathMatch: 'full', redirectTo: () => `/${preferredLanguage()}/updates` },

  // 2. Plataforma Interna (Gestão Financeira & IAM Protegidos)
  {
    path: 'dashboard',
    canActivate: [authGuard],
    data: { roles: FINANCE_ACCESS_ROLES },
    loadComponent: () =>
      import('./features/pages/dashboard/dashboard.component').then((m) => m.DashboardComponent),
  },
  {
    path: 'item-analysis',
    canActivate: [authGuard],
    data: { roles: FINANCE_ACCESS_ROLES },
    loadComponent: () =>
      import('./features/pages/item-analysis/item-analysis.component').then(
        (m) => m.ItemAnalysisComponent,
      ),
  },
  {
    path: 'expenses',
    canActivate: [authGuard],
    data: { roles: FINANCE_ACCESS_ROLES },
    loadComponent: () =>
      import('./features/pages/expenses/expense-list/expense-list.component').then(
        (m) => m.ExpenseListComponent,
      ),
  },
  {
    path: 'expenses/new',
    canActivate: [authGuard],
    data: { roles: FINANCE_ACCESS_ROLES },
    loadComponent: () =>
      import('./features/pages/expenses/expense-form/expense-form.component').then(
        (m) => m.ExpenseFormComponent,
      ),
  },
  {
    path: 'bills',
    canActivate: [authGuard],
    data: { roles: FINANCE_ACCESS_ROLES },
    loadComponent: () =>
      import('./features/pages/bills/bills.component').then((m) => m.BillsComponent),
  },
  {
    path: 'payment-methods',
    canActivate: [authGuard],
    data: { roles: FINANCE_ACCESS_ROLES },
    loadComponent: () =>
      import('./features/pages/payment-methods/payment-methods.component').then(
        (m) => m.PaymentMethodsComponent,
      ),
  },
  {
    path: 'stores',
    canActivate: [authGuard],
    data: { roles: FINANCE_ACCESS_ROLES },
    loadComponent: () =>
      import('./features/pages/stores/stores.component').then((m) => m.StoresComponent),
  },
  {
    path: 'buyers',
    canActivate: [authGuard],
    data: { roles: FINANCE_ACCESS_ROLES },
    loadComponent: () =>
      import('./features/pages/buyers/buyers.component').then((m) => m.BuyersComponent),
  },
  {
    path: 'admin',
    canActivate: [authGuard],
    data: { roles: FINANCE_ACCESS_ROLES },
    loadComponent: () =>
      import('./features/pages/admin/admin.component').then((m) => m.AdminComponent),
  },
  {
    path: 'admin/item-categories',
    canActivate: [authGuard],
    data: { roles: FINANCE_ACCESS_ROLES },
    loadComponent: () =>
      import('./features/pages/admin/item-categories/item-categories.component').then(
        (m) => m.ItemCategoriesComponent,
      ),
  },
  {
    path: 'admin/store-categories',
    canActivate: [authGuard],
    data: { roles: FINANCE_ACCESS_ROLES },
    loadComponent: () =>
      import('./features/pages/admin/store-categories/store-categories.component').then(
        (m) => m.StoreCategoriesComponent,
      ),
  },
  {
    // Criação de usuários (Keycloak + banco): só admin do Finance
    path: 'admin/users',
    canActivate: [authGuard],
    data: { roles: [KeycloakRole.FINANCE_ADMIN] },
    loadComponent: () =>
      import('./features/pages/admin/users/users.component').then((m) => m.UsersComponent),
  },
  {
    path: 'admin/user-profile',
    canActivate: [authGuard],
    data: { roles: FINANCE_ACCESS_ROLES },
    loadComponent: () =>
      import('./features/pages/admin/user-profile/user-profile.component').then(
        (m) => m.UserProfileComponent,
      ),
  },

  // 3. Redirecionamentos de Compatibilidade (Rotas legadas em Português)
  { path: 'lancamentos', redirectTo: 'expenses', pathMatch: 'full' },
  { path: 'lancamentos/novo', redirectTo: 'expenses/new', pathMatch: 'full' },
  { path: 'analytics', redirectTo: 'dashboard', pathMatch: 'full' },
  { path: 'analises', redirectTo: 'dashboard', pathMatch: 'full' },
  { path: 'analise-itens', redirectTo: 'item-analysis', pathMatch: 'full' },
  { path: 'contas', redirectTo: 'bills', pathMatch: 'full' },
  { path: 'meios-pagamento', redirectTo: 'payment-methods', pathMatch: 'full' },
  { path: 'lojas', redirectTo: 'stores', pathMatch: 'full' },
  { path: 'compradores', redirectTo: 'buyers', pathMatch: 'full' },
  { path: 'admin/categorias-itens', redirectTo: 'admin/item-categories', pathMatch: 'full' },
  { path: 'admin/categorias-lojas', redirectTo: 'admin/store-categories', pathMatch: 'full' },
  { path: 'admin/usuario', redirectTo: 'admin/user-profile', pathMatch: 'full' },

  // 4. Wildcard Catch-all
  {
    // 404 no idioma da URL (o nginx já responde com status 404)
    path: '**',
    component: NotFoundComponent,
  },
];
