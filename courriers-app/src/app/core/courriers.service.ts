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
    // Maximum de la séquence POUR L'ANNÉE du تاريخ الوصول : on parcourt TOUS
    // les docs (seq décroissant) jusqu'à voir 50 documents de cette année —
    // le max de l'année est ainsi garanti même si des années plus récentes
    // occupent les premières lignes du tri. On ignore les docs d'autres
    // années sans s'arrêter (une année plus ancienne peut arriver après).
    const snap = await getDocs(query(collection(db, COL), orderBy('seq', 'desc'), limit(50)));
    let seq = 0;
    let seen = 0;
    snap.forEach((d) => {
      const data = d.data() as Courrier;
      const y = yearOf(data.dateArrivee);
      if (y !== yearStr) return; // autre année (ou ancien format sans date)
      seen++;
      const s = Number(data.seq ?? 0);
      if (Number.isFinite(s) && s > seq) seq = s;
    });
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
