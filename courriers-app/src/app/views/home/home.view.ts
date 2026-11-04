import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthController } from '../../controllers/auth.controller';

// VIEW — page principale : choix de l'espace (cartes), comme l'app campagnes.
// Le fond et le menu (logo, nom, logout) sont fournis par le layout.
@Component({
  selector: 'app-home',
  standalone: true,
  imports: [RouterLink],
  templateUrl: './home.view.html',
  styleUrl: './home.view.css',
})
export class HomeView {
  private auth = inject(AuthController);

  /** Un interne a deux espaces (publique / privée) ; le secrétariat un seul. */
  readonly isInternal = computed(() => (this.auth.user()?.type ?? 'internal') === 'internal');
}
