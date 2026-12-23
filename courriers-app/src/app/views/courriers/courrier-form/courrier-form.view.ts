import { Component, DestroyRef, ElementRef, EventEmitter, Input, OnChanges, OnInit, Output, SimpleChanges, ViewChild, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { debounceTime } from 'rxjs';
import { CourriersController } from '../../../controllers/courriers.controller';
import {
  Courrier,
  CourrierDraft,
  DEST_STATUS_INDICATORS,
  DEST_STATUS_OPTIONS,
  blankCourrierDraft,
  courrierToDraft,
  formatNumero,
  validateCourrierDraft,
} from '../../../models/courrier.model';
import { CustomSelectComponent } from '../../../shared/components/custom-select/custom-select';
import { DateInputComponent } from '../../../shared/components/date-input/date-input';
import { DropdownComponent } from '../../../shared/components/dropdown/dropdown';
import { AutogrowDirective } from '../../../shared/directives/autogrow.directive';

/** Segment de texte d'identité (surlignage rouge des tokens correspondants). */
interface IdentiteSegment {
  text: string;
  match: boolean;
}

/** Notice d'homonymie : un courrier existant qui concerne le même الطرف المعني. */
interface IdentiteMatch {
  id: string;
  numero: string;
  status: string;
  segments: IdentiteSegment[];
}

/**
 * Mots trop courants : ignorés côté saisie pour ne pas déclencher d'alerte
 * d'homonymie sur « شركة », « société », « تونس »... (comparés normalisés :
 * minuscules, sans accents latins, sans article arabe ال/لل en tête).
 */
const IDENTITE_STOP_WORDS = new Set<string>(
  (() => {
    // Arabe
    const arabic = [
      'شركة', 'مؤجر', 'السيد', 'سيد', 'الشركة', 'مؤسسة', 'مدرسة', 'معهد', 'جامعة',
      'جمعية', 'مركز', 'هيئة', 'قسم', 'تونسية', 'التونسية', 'المؤسسة', 'الجمعية',
      'المدرسة', 'المعهد', 'الجامعة', 'المركز', 'الكلية', 'كلية', 'مدير',
      'شركات', 'شركتي', 'شركه', 'شرك',
    ];
    // Latin
    const latin = [
      'société', 'societe', 'entreprise', 'école', 'ecole', 'université', 'institut',
      'monsieur', 'employeur', 'companie', 'technopole', 'direction', 'tunisie',
      'tunisienne', 'centre', 'faculté', 'association', 'organisme', 'directeur', 'ste',
    ];
    // Pluriel latin : chaque mot + « s » (sociétés, entreprises, écoles, ste → stes...).
    const plural = latin.map((w) => `${w}s`);
    return [...arabic, ...latin, ...plural];
  })().map((w) => normalizeIdentiteToken(w)),
);

/** Normalise un token : minuscules, sans accents latins, sans ال/لل arabe en tête. */
function normalizeIdentiteToken(token: string): string {
  let t = String(token || '').trim().toLowerCase().normalize('NFD');
  t = t.replace(/[\u0300-\u036f]/g, '');
  if (/[\u0600-\u06ff]/.test(t)) t = t.replace(/^(?:ال|لل)/, '');
  return t;
}

/** Séparateurs de mots (espaces et ponctuations courantes). */
const IDENTITE_SEPARATOR_RE = /([\s,;.()\[\]{}/\\|]+)/u;

/** Découpe le texte saisi en tokens (espaces et ponctuations courantes). */
function tokenizeIdentite(text: string): string[] {
  return String(text || '')
    .split(IDENTITE_SEPARATOR_RE)
    .map((t) => t.trim())
    .filter(Boolean);
}

/** Ensemble des tokens normalisés d'une identité (pour comparaison mot entier). */
function identiteTokenSet(identite: string): Set<string> {
  const set = new Set<string>();
  const parts = String(identite || '').split(IDENTITE_SEPARATOR_RE);
  for (let i = 0; i < parts.length; i += 2) {
    const norm = normalizeIdentiteToken(parts[i]);
    if (norm) set.add(norm);
  }
  return set;
}

/**
 * Découpe l'identité en segments (tokens + séparateurs, reconstruction exacte)
 * et marque les tokens correspondant aux mots cherchés (mot entier).
 */
function buildIdentiteSegments(identite: string, tokens: string[]): IdentiteSegment[] {
  const set = new Set(tokens.filter(Boolean));
  if (!set.size) return [{ text: identite, match: false }];
  const parts = identite.split(IDENTITE_SEPARATOR_RE);
  const out: IdentiteSegment[] = [];
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (!part) continue;
    // Indices pairs = tokens, impairs = séparateurs (groupe capturant).
    const isSeparator = i % 2 === 1;
    const match = !isSeparator && set.has(normalizeIdentiteToken(part));
    out.push({ text: part, match });
  }
  return out.length ? out : [{ text: identite, match: false }];
}

// VIEW — formulaire مراسلة : affiche, valide (règles du MODEL), émet.
// Ne persiste jamais rien : c'est le contrôleur qui sauvegarde.
@Component({
  selector: 'app-courrier-form',
  standalone: true,
  imports: [ReactiveFormsModule, CustomSelectComponent, DropdownComponent, DateInputComponent, AutogrowDirective],
  templateUrl: './courrier-form.view.html',
  styleUrl: './courrier-form.view.css',
})
export class CourrierFormView implements OnInit, OnChanges {
  @Input() courrier: Courrier | null = null;
  /** Brouillon à restaurer après un échec d'enregistrement (ne rien perdre). */
  @Input() restoreDraft: CourrierDraft | null = null;
  @Input() serverError = '';
  /** Mode consultation : tous les champs désactivés, aucune soumission possible. */
  @Input() readOnly = false;
  @Output() submitted = new EventEmitter<CourrierDraft>();
  @Output() cancelled = new EventEmitter<void>();
  /** Clic sur un courrier de la notice d'homonymie : id du courrier à afficher. */
  @Output() warningSelect = new EventEmitter<string>();

  private fb = inject(FormBuilder);
  protected ctrl = inject(CourriersController);
  private destroyRef = inject(DestroyRef);

  form!: FormGroup;
  clientError = signal('');
  saving = signal(false);
  /** Valeur initiale sérialisée : le bouton d'enregistrement n'est actif que si elle change. */
  private initialSnapshot = '';
  /** Vrai si au moins un champ diffère des valeurs initiales. */
  readonly changed = signal(false);
  /**
   * Avertissements d'homonymie هوية الطرف المعني : courriers existants qui
   * concernent déjà ce même الطرف المعني (10 au maximum, les plus récents).
   */
  readonly identiteWarnings = signal<IdentiteMatch[]>([]);
  /** Nombre max de cas listés dans la notice d'homonymie. */
  private static readonly MAX_IDENTITE_WARNINGS = 10;
  @ViewChild('alertBox') private alertBox?: ElementRef<HTMLElement>;

  readonly reponseOptions = ['لا', 'نعم'];
  /** حالة المراسلة لدى الموجه إليه : libellés + indicateurs (points animés / ✅). */
  readonly destStatusOptions = DEST_STATUS_OPTIONS;
  readonly destStatusIndicators = DEST_STATUS_INDICATORS;

  get isEdit(): boolean {
    return !!this.courrier?.id;
  }

  /** Champs d'identification/réception figés pour un utilisateur interne ou en consultation. */
  get baseDisabled(): boolean {
    return this.readOnly || this.ctrl.isInternal();
  }

  /** Champs de réponse figés pour le secrétariat ou en consultation. */
  get responseDisabled(): boolean {
    return this.readOnly || this.ctrl.isSecretariat();
  }

  /**
   * حالة المراسلة لدى الموجه إليه : réservé aux utilisateurs internes,
   * et uniquement pour les courriers qui leur sont adressés.
   */
  get destStatusDisabled(): boolean {
    if (this.readOnly) return true;
    if (!this.ctrl.isInternal()) return true;
    return !this.courrier || !this.ctrl.isAddressedToMe(this.courrier);
  }

  /**
   * Interne : une fois la مراسلة « منتهية » ou « للحفظ »
   * (وضعية المراسلة), le bloc réponse est verrouillé (champs désactivés).
   */
  get responseLocked(): boolean {
    return this.ctrl.isInternal() && this.isResponseLockedStatus(this.form?.get('status')?.value);
  }

  /** وضعية المراسلة qui verrouille le bloc réponse pour un interne. */
  private isResponseLockedStatus(status: unknown): boolean {
    return status === 'منتهية' || status === 'للحفظ';
  }

  /** Applique/retire le verrou du bloc réponse sur les contrôles. */
  private applyEndedLock(): void {
    if (!this.ctrl.isInternal() || this.readOnly) return;
    const locked = this.isResponseLockedStatus(this.form.get('status')?.value);
    const keys = [
      'reponseRecue',
      'dateReponseRecue',
      'reponseFinale',
      'dateReponseFinale',
      'jihaReponse',
      'statutDestinataire',
    ];
    for (const key of keys) {
      const c = this.form.get(key);
      if (!c) continue;
      if (locked) c.disable({ emitEvent: false });
      else c.enable({ emitEvent: false });
    }
  }

  ngOnInit(): void {
    const today = new Date().toISOString().slice(0, 10);
    const d = this.restoreDraft
      ? { ...this.restoreDraft }
      : this.courrier
        ? courrierToDraft(this.courrier)
        : blankCourrierDraft(today);
    this.form = this.fb.group({
      dateArrivee: [d.dateArrivee],
      source: [d.source],
      typePartie: [d.typePartie],
      identitePartie: [d.identitePartie],
      objet: [d.objet],
      destinataire: [d.destinataire],
      dateReception: [d.dateReception],
      ihalaIla: [d.ihalaIla],
      reponseRecue: [d.reponseRecue],
      dateReponseRecue: [d.dateReponseRecue],
      reponseFinale: [d.reponseFinale],
      dateReponseFinale: [d.dateReponseFinale],
      jihaReponse: [d.jihaReponse],
      status: [d.status || 'في طور الانجاز'],
      statutDestinataire: [d.statutDestinataire || ''],
    });
    // Verrouille les champs hors périmètre du rôle (valeurs conservées via getRawValue).
    const locked = this.baseDisabled
      ? ['dateArrivee', 'source', 'typePartie', 'identitePartie', 'objet', 'destinataire', 'dateReception', 'ihalaIla']
      : ['reponseRecue', 'dateReponseRecue', 'reponseFinale', 'dateReponseFinale', 'jihaReponse'];
    for (const key of locked) this.form.get(key)?.disable({ emitEvent: false });
    // Consultation : aucune saisie possible, tous les contrôles désactivés.
    if (this.readOnly) this.form.disable({ emitEvent: false });
    // Interne : verrou du bloc réponse si وضعية المراسلة = منتهية.
    this.applyEndedLock();
    this.form
      .get('status')
      ?.valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.applyEndedLock());
    // Bouton d'enregistrement : actif seulement si une valeur diffère de l'initiale
    // (revenir aux valeurs de départ le désactive de nouveau).
    this.initialSnapshot = JSON.stringify(this.form.getRawValue());
    this.form.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.updateChanged());
    // هوية الطرف المعني : avertissement si un courrier existant concerne déjà
    // cette même personne/entité (secrétariat uniquement, simple notice).
    this.form
      .get('identitePartie')
      ?.valueChanges.pipe(takeUntilDestroyed(this.destroyRef), debounceTime(400))
      .subscribe((v) => this.checkIdentite(v));
    void this.ctrl.loadFormLists();
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['serverError']?.currentValue) {
      this.saving.set(false); // réactive le bouton (le popup reste ouvert sur erreur)
      this.scrollToAlert();
    }
  }

  /** Fait défiler le popup jusqu'au message d'alerte dès son apparition. */
  private scrollToAlert(): void {
    setTimeout(
      () => this.alertBox?.nativeElement.scrollIntoView({ behavior: 'smooth', block: 'nearest' }),
      0,
    );
  }

  async onNewRef(kind: 'source' | 'partie_type' | 'ihala', value: string): Promise<void> {
    const saved = await this.ctrl.addRef(kind, value);
    if (kind === 'source') this.form.patchValue({ source: saved });
    else if (kind === 'partie_type') this.form.patchValue({ typePartie: saved });
    else this.form.patchValue({ ihalaIla: saved });
  }

  /**
   * الإجابة الواردة : si «لا», aucune date de réponse ne peut exister.
   * La date est vidée (placeholder اختر...) et le reste même si l'on repasse
   * à «نعم» : l'utilisateur doit saisir la vraie date.
   */
  onReponseRecueChange(value: unknown): void {
    const v = String(value ?? '');
    this.form.patchValue({ reponseRecue: v });
    if (v !== 'نعم') this.form.patchValue({ dateReponseRecue: '' });
  }

  /**
   * Notice d'homonymie sur هوية الطرف المعني (secrétariat uniquement).
   * Tokens significatifs saisis (mots vides ignorés) cherchés dans chaque
   * courrier existant (hors courrier en cours) ; liste tous les correspondants
   * (10 max, les plus récents), avec le texte correspondant surligné.
   */
  private checkIdentite(value: string): void {
    this.identiteWarnings.set([]);
    if (this.readOnly || !this.ctrl.isSecretariat()) return;
    const tokens = this.significantIdentiteTokens(value);
    if (!tokens.length) return;
    const self = this.courrier?.id ?? null;
    const found: Array<{ c: Courrier; hits: string[] }> = [];
    for (const c of this.ctrl.all()) {
      if (c.id === self) continue;
      const identite = String(c.identitePartie || '').trim();
      if (!identite) continue;
      // Comparaison mot entier : le token saisi doit égaler un mot de l'identité.
      const words = identiteTokenSet(identite);
      const hits = tokens.filter((t) => words.has(t));
      if (hits.length) found.push({ c, hits });
    }
    if (!found.length) return;
    found.sort(
      (a, b) =>
        String(b.c.dateArrivee || '').localeCompare(String(a.c.dateArrivee || '')) ||
        (b.c.seq ?? 0) - (a.c.seq ?? 0),
    );
    this.identiteWarnings.set(
      found.slice(0, CourrierFormView.MAX_IDENTITE_WARNINGS).map(({ c, hits }) => ({
        id: c.id ?? '',
        numero: formatNumero(c),
        status: (c.status || '').trim(),
        segments: buildIdentiteSegments(String(c.identitePartie || '').trim(), hits),
      })),
    );
  }

  /** Tokens significatifs saisis : ≥ 3 caractères, hors mots vides, dédupliqués. */
  private significantIdentiteTokens(value: string): string[] {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const raw of tokenizeIdentite(value)) {
      const key = normalizeIdentiteToken(raw);
      if (key.length < 3 || IDENTITE_STOP_WORDS.has(key) || seen.has(key)) continue;
      seen.add(key);
      out.push(key);
    }
    return out;
  }

  /** Clic sur un élément de la notice : ferme le formulaire et va vers ce courrier. */
  onWarningClick(id: string): void {
    if (!id) return;
    this.identiteWarnings.set([]);
    this.warningSelect.emit(id);
  }

  /** Compare la valeur courante (y compris champs désactivés) au snapshot initial. */
  private updateChanged(): void {
    this.changed.set(JSON.stringify(this.form.getRawValue()) !== this.initialSnapshot);
  }

  submit(): void {
    if (this.readOnly) return; // consultation : jamais de soumission
    const draft = this.form.getRawValue() as CourrierDraft;
    const errors = validateCourrierDraft(draft, this.ctrl.fieldScope()); // validation = MODEL
    if (errors.length) {
      this.clientError.set(errors[0]);
      this.scrollToAlert();
      return;
    }
    this.clientError.set('');
    this.saving.set(true);
    this.submitted.emit(draft);
    // Le parent ferme le popup après sauvegarde ; on réactive le bouton
    // au prochain submit (le composant est recréé à chaque ouverture).
  }
}
