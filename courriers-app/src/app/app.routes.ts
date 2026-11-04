import { Routes } from '@angular/router';
import { authGuard, internalGuard } from './core/guards';
import { MainLayoutComponent } from './layout/main-layout';

export const routes: Routes = [
  {
    path: 'login',
    loadComponent: () => import('./views/auth/login/login.view').then((m) => m.LoginView),
  },
  {
    // Application une seule page : layout commun (fond + menu) et vues internes.
    path: '',
    component: MainLayoutComponent,
    canActivate: [authGuard],
    children: [
      {
        path: '',
        loadComponent: () => import('./views/home/home.view').then((m) => m.HomeView),
      },
      {
        // الصفحة الخاصة : espace de travail selon le rôle.
        path: 'private',
        data: { mode: 'private' },
        loadComponent: () =>
          import('./views/courriers/courriers-list/courriers-list.view').then(
            (m) => m.CourriersListView,
          ),
      },
      {
        // الصفحة العامة : tous les courriers en lecture seule (internes uniquement).
        path: 'public',
        canActivate: [internalGuard],
        data: { mode: 'public' },
        loadComponent: () =>
          import('./views/courriers/courriers-list/courriers-list.view').then(
            (m) => m.CourriersListView,
          ),
      },
      {
        // حساب المستعمل : informations personnelles + changement de mot de passe.
        path: 'my-account',
        loadComponent: () =>
          import('./views/account/my-account.view').then((m) => m.MyAccountView),
      },
    ],
  },
  { path: '**', redirectTo: '' },
];
