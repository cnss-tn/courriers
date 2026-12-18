// MODEL — pur : aucune dépendance Angular/Firebase.
// Toute règle métier sur les courriers vit ici (et pas dans les vues).

export type ReponseRecue = 'نعم' | 'لا';

export interface Courrier {
  id?: string;
  /** Séquence numérique annuelle : 1..99999 pour l'année de dateArrivee
   *  (attribuée automatiquement à la création). */
  seq: number;
  dateArrivee: string; // YYYY-MM-DD
  source: string;
  typePartie: string;
  /** Matricule + raison sociale dans le même champ */
  identitePartie: string;
  objet: string;
  /** Contrôleur de la direction ou « الأرشيف » */
  destinataire: string;
  dateReception: string; // YYYY-MM-DD
  ihalaIla: string;
  reponseRecue: ReponseRecue;
  dateReponseRecue: string;
  reponseFinale: string;
  dateReponseFinale: string;
  jihaReponse: string;
  status?: string; // وضعية المراسلة
  /** حالة المراسلة لدى الموجه إليه ('' | 'قيد المعالجة' | 'تمت المعالجة'). */
  statutDestinataire?: string;
  createdAt?: number;
  createdBy?: string;
  updatedAt?: number;
}

/** Données saisies dans le formulaire (sans id/seq : gérés par le contrôleur). */
export interface CourrierDraft {
  dateArrivee: string;
  source: string;
  typePartie: string;
  identitePartie: string;
  objet: string;
  destinataire: string;
  dateReception: string;
  ihalaIla: string;
  reponseRecue: ReponseRecue;
  dateReponseRecue: string;
  reponseFinale: string;
  dateReponseFinale: string;
  jihaReponse: string;
  status?: string;
  statutDestinataire?: string;
}

/** Valeurs du champ « حالة المراسلة لدى الموجه إليه ». */
export const DEST_STATUS_IN_PROGRESS = 'قيد المعالجة';
export const DEST_STATUS_DONE = 'تمت المعالجة';
export const DEST_STATUS_OPTIONS = [DEST_STATUS_IN_PROGRESS, DEST_STATUS_DONE];
/** Option de filtre « aucune des deux » : documents dont le champ est vide. */
export const DEST_STATUS_NONE = '-';

/** Indicateur visuel par valeur : points animés (en cours) ou ✅ (traité). */
export const DEST_STATUS_INDICATORS: Record<string, 'dots' | 'check'> = {
  [DEST_STATUS_IN_PROGRESS]: 'dots',
  [DEST_STATUS_DONE]: 'check',
};

/** Indicateur d'une valeur du champ ('' si aucune valeur connue). */
export function destStatusIndicator(v: string | undefined | null): 'dots' | 'check' | '' {
  return DEST_STATUS_INDICATORS[String(v ?? '')] ?? '';
}

export const ARCHIVE_DESTINATAIRE = 'الأرشيف';

export function blankCourrierDraft(today: string): CourrierDraft {
  return {
    dateArrivee: today,
    source: '',
    typePartie: '',
    identitePartie: '',
    objet: '',
    destinataire: '',
    dateReception: today,
    ihalaIla: '',
    reponseRecue: 'لا' as ReponseRecue, // défaut pour secrétariat (non modifiable)
    dateReponseRecue: '',
    reponseFinale: '',
    dateReponseFinale: '',
    jihaReponse: '',
    status: 'في طور الانجاز',
    statutDestinataire: '',
  };
}

export function courrierToDraft(c: Courrier): CourrierDraft {
  return {
    dateArrivee: c.dateArrivee,
    source: c.source,
    typePartie: c.typePartie,
    identitePartie: c.identitePartie,
    objet: c.objet,
    destinataire: c.destinataire,
    dateReception: c.dateReception,
    ihalaIla: c.ihalaIla,
    reponseRecue: c.reponseRecue,
    dateReponseRecue: c.dateReponseRecue,
    reponseFinale: c.reponseFinale,
    dateReponseFinale: c.dateReponseFinale,
    jihaReponse: c.jihaReponse,
    status: c.status || 'في طور الانجاز',
    statutDestinataire: c.statutDestinataire || '',
  };
}

/**
 * Portée de validation selon le rôle :
 * - base     : secrétariat (champs d'identification + réception) ;
 * - response : interne (champs de réponse) ;
 * - all      : les deux (compatibilité).
 */
export type CourrierValidationScope = 'base' | 'response' | 'all';

/** Validation métier : retourne la liste des erreurs (arabe), vide si OK. */
export function validateCourrierDraft(
  d: CourrierDraft,
  scope: CourrierValidationScope = 'all',
): string[] {
  const errors: string[] = [];
  if (scope !== 'response') {
    const required: Array<[string, string]> = [
      [d.dateArrivee, 'تاريخ الوصول إجباري'],
      [d.source, 'المصدر إجباري'],
      [d.typePartie, 'نوع الطرف المعني إجباري'],
      [d.identitePartie, 'هوية الطرف المعني إجبارية'],
      [d.objet, 'الموضوع إجباري'],
      [d.destinataire, 'الموجَّه إليه إجباري'],
      [d.dateReception, 'تاريخ الاستلام إجباري'],
    ];
    for (const [v, msg] of required) {
      if (!String(v || '').trim()) errors.push(msg);
    }
  }
  if (scope !== 'base') {
    if (!d.reponseRecue) {
      errors.push('يرجى اختيار الإجابة الواردة');
    } else if (d.reponseRecue !== 'نعم' && d.reponseRecue !== 'لا') {
      errors.push('قيمة الرد المستلم غير صالحة');
    }
    if (d.reponseRecue === 'نعم' && !String(d.dateReponseRecue || '').trim()) {
      errors.push('يرجى إدخال تاريخ الإجابة الواردة (الإجابة نعم)');
    }
  }
  return errors;
}

/**
 * Affichage du الرقم « année-xxxxx » : ex. (2026, 9) -> « 2026-00009 ».
 * `year` : année (celle du تاريخ الوصول) ; `seq` : séquence annuelle
 * (jamais de #). Si l'année est absente (ancien doc sans date), on renvoie
 * « xxxxx » seul.
 */
export function formatSeq(seq: number | string, year?: number | string): string {
  const num = String(seq ?? '').padStart(5, '0');
  const y = String(year ?? '').trim();
  return y ? `${y}-${num}` : num;
}

/** Année d'une date ISO « YYYY-MM-DD » ('' si absente/invalide). */
export function yearOf(dateISO: string | undefined | null): string {
  const y = String(dateISO || '').slice(0, 4);
  return /^\d{4}$/.test(y) ? y : '';
}

/** Formate le الرقم d'un courrier : année du تاريخ الوصول + seq annuel. */
export function formatNumero(c: Pick<Courrier, 'seq' | 'dateArrivee'>): string {
  return formatSeq(c.seq, yearOf(c.dateArrivee));
}
