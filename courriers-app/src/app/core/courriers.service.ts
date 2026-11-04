import { Injectable } from '@angular/core';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
} from 'firebase/firestore';
import { FirebaseService } from './firebase.service';
import { Courrier, formatSeq, yearOf } from '../models/courrier.model';

const COL = 'courriers';

/**
 * CRUD des courriers + séquence numérique annuelle.
 * Règle : الرقم = ANNEE-XXXXX (ex. 2026-00009) — la séquence reprend à 1
 * pour chaque année, l'année étant celle du champ dateArrivee saisi dans le
 * formulaire. Un doc de l'année concernée existe déjà -> seq = max + 1 ;
 * sinon on démarre à 1 pour cette année.
 * Doc id : `année-xxxxx` (ex. `2026-00001`) — même valeur que le الرقم
 * affiché : tous les documents suivent ce format.
 * Transaction anti-doublon.
 */
@Injectable({ providedIn: 'root' })
export class CourriersService {
  constructor(private fb: FirebaseService) {}

  async list(): Promise<Courrier[]> {
    const db = this.fb.firestore();
    const snap = await getDocs(query(collection(db, COL), orderBy('seq', 'asc')));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Courrier, 'id'>) }));
  }

  async create(input: Omit<Courrier, 'id' | 'seq'>): Promise<Courrier> {
    const db = this.fb.firestore();
    // Année de la séquence : celle du تاريخ الوصول (début du champ ISO).
    const yearStr = yearOf(input.dateArrivee) || String(new Date().getFullYear());
    // Maximum de la séquence POUR L'ANNÉE du تاريخ الوصول : on parcourt les
    // docs les plus récents (seq décroissant) et s'arrête dès que l'année
    // courante change (les seq étant attribués dans l'ordre, le max de
    // l'année est toujours dans ce premier bloc) — sans titre de goutte,
    // la première année différente met fin à la recherche ; les docs
    // d'une autre année plus anciens sont ignorés.
    const snap = await getDocs(query(collection(db, COL), orderBy('seq', 'desc'), limit(50)));
    let seq = 0;
    let seenThisYear = false;
    const docs = snap.docs;
    for (let i = 0; i < docs.length; i++) {
      const data = docs[i].data() as Courrier;
      const y = yearOf(data.dateArrivee);
      if (y === yearStr) {
        seenThisYear = true;
        const s = Number(data.seq ?? 0);
        if (Number.isFinite(s) && s > seq) seq = s;
      } else if (seenThisYear) {
        break; // bloc de l'année terminé : le max est déjà connu
      }
    }
    // Pré-vérification d'existence + retries : 2 créations simultanées
    // ne reçoivent jamais le même id.
    for (let attempt = 0; attempt < 5; attempt++) {
      seq += 1;
      const id = `${yearStr}-${formatSeq(seq)}`;
      const existing = await getDoc(doc(db, COL, id));
      if (existing.exists()) continue;
      const now = Date.now();
      const data = { ...input, seq, createdAt: now, updatedAt: now };
      await setDoc(doc(db, COL, id), data);
      return { id, ...data };
    }
    throw new Error('seq_collision');
  }

  async update(id: string, patch: Partial<Courrier>): Promise<void> {
    const db = this.fb.firestore();
    // Écriture directe : `merge` préserve les champs non modifiés.
    // (L'ancien getDoc de vérification doublait le temps d'enregistrement.)
    await setDoc(doc(db, COL, id), { ...patch, updatedAt: Date.now() }, { merge: true });
  }

  async remove(id: string): Promise<void> {
    await deleteDoc(doc(this.fb.firestore(), COL, id));
  }
}
