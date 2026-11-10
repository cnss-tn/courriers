import { Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';
import { AuthController } from '../controllers/auth.controller';
import { BackgroundComponent } from '../shared/components/background/background';
import { FooterComponent } from '../shared/components/footer/footer';

/** Layout une seule page : logo + nom (vers mon-compte) + logout fixes, contenu, crédit. */
@Component({
  selector: 'app-main-layout',
  standalone: true,
  imports: [RouterOutlet, RouterLink, BackgroundComponent, FooterComponent],
  template: `
    <app-background></app-background>
    <a routerLink="/" class="page-logo-link" title="الصفحة الرئيسية" aria-label="الصفحة الرئيسية">
      <img src="images/cnss_logo.svg" alt="CNSS" class="page-logo" width="34" height="34" />
    </a>
    <button type="button" class="page-logout" (click)="logout()" title="خروج">
      <img src="images/off_icon.svg" alt="خروج" width="24" height="24" />
    </button>
    @if (auth.arName()) {
      <button type="button" class="page-user" [class.page-user-plain]="onAccount()" (click)="goToAccount()" title="حساب المستعمل">{{ auth.arName() }}</button>
    }
    @if (!onHome()) {
      <button type="button" class="page-home" (click)="goHome()" title="الصفحة الرئيسية" aria-label="الصفحة الرئيسية">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 10.5 12 3l9 7.5" /><path d="M5 9.5V21h5v-6h4v6h5V9.5" /></svg>
      </button>
    }
    <main class="container-fluid composed-main" [class.composed-main--fill]="onCourriers()" dir="rtl">
      <router-outlet></router-outlet>
    </main>
    <app-footer></app-footer>
  `,
})
export class MainLayoutComponent {
  protected auth = inject(AuthController);

  private router = inject(Router);

  /** Vrai sur la page principale : le bouton home n'y a pas sa place. */
  protected readonly onHome = toSignal(
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      map((e) => e.urlAfterRedirects === '/'),
    ),
    { initialValue: this.router.url === '/' },
  );

  /** Vrai sur mon-compte : le nom redevient un simple indicatif (non cliquable). */
  protected readonly onAccount = toSignal(
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      map((e) => e.urlAfterRedirects === '/my-account'),
    ),
    { initialValue: this.router.url === '/my-account' },
  );

  /**
   * Pages avec tableau : elles occupent exactement la hauteur du viewport
   * (pas de scroll de page, lignes par page calculées dynamiquement).
   */
  protected readonly onCourriers = toSignal(
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      map((e) => /^\/(private|public)(\?|$)/.test(e.urlAfterRedirects)),
    ),
    { initialValue: /^\/(private|public)(\?|$)/.test(this.router.url) },
  );

  /** Ouvre la page mon-compte. */
  goToAccount(): void {
    void this.router.navigateByUrl('/my-account');
  }

  /** Bouton home des pages utilisateur : retour à la page principale. */
  goHome(): void {
    void this.router.navigateByUrl('/');
  }

  logout(): void {
    this.auth.logout();
  }
}
