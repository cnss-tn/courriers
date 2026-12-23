import { AfterViewInit, Component, ElementRef, NgZone, OnDestroy, OnInit, ViewChild, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { CourriersController } from '../../../controllers/courriers.controller';
import { Courrier, CourrierDraft, DEST_STATUS_INDICATORS, DEST_STATUS_NONE, DEST_STATUS_OPTIONS, formatNumero, destStatusIndicator } from '../../../models/courrier.model';
import { ExportButtonsComponent } from '../../../shared/components/export-buttons/export-buttons';
import { DropdownComponent } from '../../../shared/components/dropdown/dropdown';
import { LoaderComponent } from '../../../shared/components/loader/loader';
import { PaginationComponent } from '../../../shared/components/pagination/pagination';
import { PopupModalComponent } from '../../../shared/components/popup-modal/popup-modal';
import { CourrierFormView } from '../courrier-form/courrier-form.view';
import { AuthService } from '../../../core/auth.service';

// VIEW — registre des مراسلات : aucun accès direct aux services,
// tout passe par CourriersController. L'état local (popups) reste ici
// car c'est de l'état d'interface, pas métier.
@Component({
  selector: 'app-courriers-list',
  standalone: true,
  imports: [
    FormsModule,
    LoaderComponent,
    PaginationComponent,
    ExportButtonsComponent,
    DropdownComponent,
    PopupModalComponent,
    CourrierFormView,
  ],
  templateUrl: './courriers-list.view.html',
  styleUrl: './courriers-list.view.css',
})
export class CourriersListView implements OnInit, AfterViewInit, OnDestroy {
  protected ctrl = inject(CourriersController);
  protected auth = inject(AuthService);
  private route = inject(ActivatedRoute);
  private ngZone = inject(NgZone);

  /** Consultation publique : tous les courriers, aucune action de modification. */
  readonly isPublic = signal(false);

  get pageTitle(): string {
    return this.isPublic() ? 'الصفحة العامة' : 'التصرف في المراسلات';
  }

  showForm = signal(false);
  editing = signal<Courrier | null>(null);
  saveError = signal('');
  /** Valeurs saisies à restaurer si l'enregistrement échoue après fermeture. */
  restoreDraft = signal<CourrierDraft | null>(null);
  /** Évite qu'une sauvegarde lente rouvre/ferme un popup ouvert entre-temps. */
  private saveToken = 0;

  /** Options du champ رد نهائي. */
  readonly reponseOptions = ['نعم', 'لا'];
  /** Formatter du الرقم : « année-xxxxx » (année du تاريخ الوصول + seq annuel). */
  protected readonly fmtSeq = formatNumero;
  /** Indicateur du statut « chez le destinataire » (points animés / ✅). */
  protected readonly destIndicator = destStatusIndicator;
  /** Options/indicateurs du filtre et du formulaire de ce statut. */
  protected readonly destStatusOptions = DEST_STATUS_OPTIONS;
  protected readonly destStatusIndicators = DEST_STATUS_INDICATORS;
  /** Filtre : les deux icônes + « - » (aucune des deux, champ vide). */
  protected readonly destStatusFilterOptions = [...DEST_STATUS_OPTIONS, DEST_STATUS_NONE];

  /** Sonde invisible (même police que les toggles des filtres) pour mesurer les options. */
  @ViewChild('fitProbe') private fitProbe?: ElementRef<HTMLElement>;

  /** Conteneur défilant du tableau (détection de fin de défilement horizontal). */
  @ViewChild('tableScroll') private tableScroll?: ElementRef<HTMLElement>;

  /** Vrai quand le défilement horizontal est au bout : l'ombre de la colonne figée n'est plus utile. */
  tableAtEnd = signal(false);

  /** Suivi de la hauteur du conteneur tableau (nombre de lignes adaptatif). */
  private resizeObserver?: ResizeObserver;
  private measureTimer?: ReturnType<typeof setTimeout>;
  private readonly onWindowResize = () => this.scheduleMeasure();

  /** Recale les colonnes figées dès que le contenu du tableau change. */
  private readonly stickySync = effect(() => {
    this.ctrl.slice();
    this.scheduleMeasure();
  });

  onTableScroll(e: Event): void {
    const el = e.target as HTMLElement;
    const max = el.scrollWidth - el.clientWidth;
    this.tableAtEnd.set(max <= 0 || Math.abs(el.scrollLeft) >= max - 1);
  }

  private syncTableEdge(): void {
    const el = this.tableScroll?.nativeElement;
    if (!el || !el.querySelector('table')) return;
    const max = el.scrollWidth - el.clientWidth;
    this.tableAtEnd.set(max <= 0 || Math.abs(el.scrollLeft) >= max - 1);
  }

  /**
   * Ajuste le nombre de lignes par page à l'espace vertical réellement
   * disponible dans le tableau : en-tête + lignes doivent tenir dans le
   * conteneur, sans scroll vertical ni espace perdu sous la dernière ligne.
   */
  private measureRows(): void {
    const wrap = this.tableScroll?.nativeElement;
    if (!wrap || this.ctrl.loading()) return;
    this.syncStickyOffsets();
    const thead = wrap.querySelector('thead');
    const row = wrap.querySelector('tbody tr.courrier-row');
    if (!thead || !row) return;
    const rowHeight = row.getBoundingClientRect().height;
    const headHeight = thead.getBoundingClientRect().height;
    if (rowHeight <= 0) return;
    // clientHeight exclut la barre de défilement horizontale ; -2 px de marge
    // pour absorber les arrondis de bordure.
    const available = wrap.clientHeight - headHeight - 2;
    if (available <= 0) return;
    const rows = Math.max(1, Math.min(50, Math.floor(available / rowHeight)));
    // ResizeObserver s'exécute hors zone Angular : on revient dans la zone.
    this.ngZone.run(() => this.ctrl.setPageSize(rows));
  }

  private scheduleMeasure(): void {
    clearTimeout(this.measureTimer);
    this.measureTimer = setTimeout(() => {
      this.measureTimer = undefined;
      this.measureRows();
    }, 0);
  }

  /**
   * Largeurs réelles des colonnes figées (إجراءات، وضعية المراسلة) :
   * les décalages `inset-inline-end` des colonnes collantes en dépendent.
   */
  private syncStickyOffsets(): void {
    const wrap = this.tableScroll?.nativeElement;
    if (!wrap) return;
    const action = wrap.querySelector<HTMLElement>('thead th.action-cell');
    const status = wrap.querySelector<HTMLElement>('thead th.col-status');
    if (!action || !status) return;
    // Valeurs exactes (pas d'arrondi) : un arrondi laisse un liseré
    // sous-pixel entre les colonnes figées, par lequel on voit le contenu.
    wrap.style.setProperty('--w-action', `${action.getBoundingClientRect().width}px`);
    wrap.style.setProperty('--w-status', `${status.getBoundingClientRect().width}px`);
  }

  /**
   * Largeur du filtre = plus longue option mesurée + chrome
   * (paddings toggle, chevron, ✕, espacements, marge).
   * `withCode` : les options affichent un badge code (مصدر).
   * `max` : plafond optionnel (le toggle tronque avec …, le panneau garde le texte entier).
   * Mesure mise en cache : la valeur doit être stable d'une détection à
   * l'autre (sinon erreur NG0100 en mode dev). Le cache est vidé quand les
   * polices sont chargées (voir ngAfterViewInit).
   */
  private readonly widthCache = new Map<string, number>();

  filterWidth(opts: string[], withCode = false, max = 0): string {
    // Liste de référence pas encore chargée : on prend directement le plafond.
    // Sinon la largeur (estimée sur « الكل ») grandirait visiblement quand les
    // options arrivent de Firestore, après le premier rendu.
    if (!opts.length && max) return `${max}px`;
    const key = `${withCode ? 1 : 0}|${max}|${opts.join('\u241f')}`;
    let text = this.widthCache.get(key);
    if (text === undefined) {
      const all = [...opts, 'الكل'];
      const el = this.fitProbe?.nativeElement;
      text = 0;
      if (el) {
        for (const o of all) {
          el.textContent = o || 'الكل';
          text = Math.max(text, el.scrollWidth);
        }
      } else {
        const longest = all.reduce((m, o) => Math.max(m, (o || '').length), 0);
        text = longest * 7;
      }
      this.widthCache.set(key, text);
    }
    return `${Math.min(Math.ceil(text) + 76 + (withCode ? 56 : 0), max || Infinity)}px`;
  }

  async ngOnInit(): Promise<void> {
    this.isPublic.set(this.route.snapshot.data['mode'] === 'public');
    this.ctrl.setPublicMode(this.isPublic());
    await this.ctrl.reload();
    await this.ctrl.loadFormLists();
    setTimeout(() => this.syncTableEdge());
    // Après le premier rendu des lignes : calcule la taille de page adaptée.
    setTimeout(() => this.scheduleMeasure(), 0);
  }

  ngAfterViewInit(): void {
    const el = this.tableScroll?.nativeElement;
    if (el && typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.scheduleMeasure());
      this.resizeObserver.observe(el);
    }
    window.addEventListener('resize', this.onWindowResize);
    // Les polices modifient la hauteur des lignes : re-mesurer une fois prêtes.
    if (typeof document !== 'undefined' && document.fonts) {
      void document.fonts.ready.then(() => {
        this.widthCache.clear();
        this.scheduleMeasure();
      });
    }
    // Après le premier tick (la sonde est rendue) : largeurs réelles + lignes.
    setTimeout(() => {
      this.widthCache.clear();
      this.scheduleMeasure();
    }, 0);
  }

  ngOnDestroy(): void {
    clearTimeout(this.measureTimer);
    this.resizeObserver?.disconnect();
    window.removeEventListener('resize', this.onWindowResize);
    // Retour à l'espace de travail : la page publique ne doit pas laisser
    // le périmètre « tous les courriers » actif.
    this.ctrl.setPublicMode(false);
  }

  openCreate(): void {
    if (this.isPublic()) return;
    this.saveToken++;
    this.restoreDraft.set(null);
    this.editing.set(null);
    this.saveError.set('');
    this.showForm.set(true);
  }

  openEdit(c: Courrier): void {
    if (this.isPublic()) return;
    this.saveToken++;
    this.restoreDraft.set(null);
    this.editing.set(c);
    this.saveError.set('');
    this.showForm.set(true);
  }

  /** Consultation publique : ouvre la fiche en lecture seule (tous les champs désactivés). */
  openView(c: Courrier): void {
    this.saveToken++;
    this.restoreDraft.set(null);
    this.editing.set(c);
    this.saveError.set('');
    this.showForm.set(true);
  }

  async onSubmitted(draft: CourrierDraft): Promise<void> {
    const token = ++this.saveToken;
    const id = this.editing()?.id ?? null;
    const edited = this.editing();
    this.saveError.set('');

    // L'écriture démarre tout de suite (l'utilisateur voit le spinner du bouton),
    // mais le popup reste ~0,25 s de plus pour rendre l'action perceptible.
    const saving = this.ctrl.save(draft, id);
    let settled = false;
    let settledErr: string | null = null;
    void saving.then((e) => { settled = true; settledErr = e; }, () => { settled = true; settledErr = 'خطأ أثناء التسجيل'; });

    await new Promise<void>((r) => setTimeout(r, 260));
    if (token !== this.saveToken) return; // un autre formulaire a été ouvert entre-temps

    // Échec déjà connu : on garde le popup ouvert avec le message.
    if (settled && settledErr) {
      this.saveError.set(settledErr);
      return;
    }

    // Fermeture : l'écriture Firestore continue derrière (si encore en cours).
    this.showForm.set(false);
    this.editing.set(null);
    if (!settled) {
      const err = await saving;
      if (token !== this.saveToken) return;
      if (err) {
        // Échec : on rouvre avec les valeurs saisies et le message d'erreur.
        this.restoreDraft.set({ ...draft });
        this.editing.set(edited);
        this.saveError.set(err);
        this.showForm.set(true);
        return;
      }
    }
    this.restoreDraft.set(null);
    // Se placer sur la page où se trouve le courrier qui vient d'être enregistré.
    this.focusSavedCourrier(this.ctrl.lastSavedId());
  }

  /** Clic sur un courrier de la notice d'homonymie : ferme le formulaire et va vers sa ligne. */
  onWarningSelect(id: string): void {
    if (!id) return;
    this.saveToken++;
    this.showForm.set(false);
    this.editing.set(null);
    this.restoreDraft.set(null);
    this.saveError.set('');
    this.revealCourrier(id, true);
  }

  /** Affiche la page contenant le courrier `id`, fait défiler jusqu'à sa ligne et la met en évidence. */
  private focusSavedCourrier(id: string | null): void {
    // Ligne sortie du filtre après modification : on garde les filtres actifs
    // (l'utilisateur les a choisis ; les effacer l'obligerait à les refaire).
    this.revealCourrier(id, false);
  }

  /**
   * Navigue vers la page du courrier `id` et met sa ligne en évidence.
   * `resetIfHidden` : si la ligne est masquée par les filtres actifs, on les
   * efface (navigation explicite vers un courrier précis).
   */
  private revealCourrier(id: string | null, resetIfHidden: boolean): void {
    if (!id) return;
    let index = this.ctrl.sorted().findIndex((c) => c.id === id);
    if (index < 0 && resetIfHidden) {
      this.ctrl.resetFilters();
      index = this.ctrl.sorted().findIndex((c) => c.id === id);
    }
    if (index < 0) return;
    this.ctrl.goTo(Math.floor(index / this.ctrl.pageSize()) + 1);
    // Laisse le temps à la page de se rendre avant de cibler la ligne.
    setTimeout(() => this.revealRow(id), 80);
  }

  private revealRow(id: string): void {
    const row = document.querySelector<HTMLElement>(
      `app-courriers-list tr.courrier-row[data-id="${id}"]`,
    );
    if (!row) return;
    row.scrollIntoView({ block: 'center', behavior: 'smooth' });
    row.classList.add('row-flash');
    setTimeout(() => row.classList.remove('row-flash'), 1600);
  }

  async remove(c: Courrier): Promise<boolean> {
    if (!confirm('هل أنت متأكد من حذف هذه المراسلة ؟')) return false;
    const err = await this.ctrl.remove(c);
    if (err) { alert(err); return false; }
    return true;
  }
}
