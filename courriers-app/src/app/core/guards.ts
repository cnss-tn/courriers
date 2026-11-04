import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from './auth.service';

export const authGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  if (!auth.currentUser()?.token || auth.isSessionExpired()) {
    auth.checkNow();
    router.navigate(['/login']);
    return false;
  }
  return true;
};

/** Espace public (route /public) : réservé aux utilisateurs de type « internal ». */
export const internalGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  if (!auth.currentUser()?.token || auth.isSessionExpired()) {
    auth.checkNow();
    return router.createUrlTree(['/login']);
  }
  const type = auth.currentUser()?.type ?? 'internal';
  return type === 'internal' ? true : router.createUrlTree(['/']);
};
