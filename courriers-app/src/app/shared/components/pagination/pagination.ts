import { Component, EventEmitter, Input, Output } from '@angular/core';

/** Pagination réutilisable (clone campagnes). */
@Component({
  selector: 'app-pagination',
  standalone: true,
  templateUrl: './pagination.html',
  styleUrl: './pagination.css',
})
export class PaginationComponent {
  /** Nombre maximum de boutons de page affichés (les autres passent par précédent/suivant). */
  private static readonly MAX_PAGE_BUTTONS = 15;

  @Input() page = 1;
  @Input() totalPages = 1;
  @Input() total = 0;
  @Input() filtered = 0;
  @Input() pageSize = 5;
  @Input() unit = 'مراسلة';
  @Input() unitPlural = 'مراسلات';
  @Output() pageChange = new EventEmitter<number>();

  /**
   * Fenêtre glissante de 15 pages maximum, centrée sur la page courante et
   * bornée aux extrémités : les pages hors fenêtre restent accessibles via
   * les boutons الصفحة السابقة / الصفحة التالية.
   */
  pages(): number[] {
    const total = Math.max(1, this.totalPages);
    const size = Math.min(total, PaginationComponent.MAX_PAGE_BUTTONS);
    const current = Math.min(Math.max(1, this.page), total);
    const start = Math.max(
      1,
      Math.min(current - Math.floor(size / 2), total - size + 1),
    );
    return Array.from({ length: size }, (_, i) => start + i);
  }

  label(): string {
    if (this.total === this.filtered) return `${this.total} ${this.total > 1 ? this.unitPlural : this.unit}`;
    return `${this.filtered} / ${this.total} ${this.unitPlural}`;
  }
}
