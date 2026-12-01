// Conversas entre paciente e psicólogo (Firestore).
//   conversations/{patientId_professionalId}            dados da conversa
//   conversations/{id}/messages/{mensagem}              mensagens
import { db } from "../firebase/firebase-init.js";
import {
  doc,
  collection,
  query,
  where,
  orderBy,
  limit,
  onSnapshot,
  writeBatch,
  serverTimestamp,
  updateDoc,
  getDoc,
  getDocs,
  deleteDoc,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

export const convoId = (patientId, professionalId) => `${patientId}_${professionalId}`;
export const ms = (ts) => (ts && typeof ts.toMillis === "function" ? ts.toMillis() : 0);

export function isUnread(conversation, uid) {
  if (!conversation.lastMessageAt || conversation.lastSenderId === uid) return false;
  const readAt = uid === conversation.patientId ? conversation.patientReadAt : conversation.professionalReadAt;
  return ms(conversation.lastMessageAt) > ms(readAt);
}

const read = (snap) => ({ id: snap.id, ...snap.data({ serverTimestamps: "estimate" }) });

// Observa as conversas do usuário (como paciente e como profissional).
// onList(lista, { ready }) a cada mudança; onChange(mudança, { initial }) para cada documento alterado.
export function watchConversations(uid, { onList, onChange }) {
  const maps = { patientId: new Map(), professionalId: new Map() };
  const primed = { patientId: false, professionalId: false };
  const emit = () => {
    const list = [...new Map([...maps.patientId, ...maps.professionalId]).values()].sort(
      (a, b) => ms(b.lastMessageAt) - ms(a.lastMessageAt),
    );
    onList?.(list, { ready: primed.patientId && primed.professionalId });
  };
  const stops = ["patientId", "professionalId"].map((field) =>
    onSnapshot(
      query(collection(db, "conversations"), where(field, "==", uid)),
      (snap) => {
        const initial = !primed[field];
        snap.docChanges().forEach((change) => {
          if (change.type === "removed") maps[field].delete(change.doc.id);
          else maps[field].set(change.doc.id, read(change.doc));
          onChange?.({ type: change.type, conversation: read(change.doc) }, { initial });
        });
        primed[field] = true;
        emit();
      },
      (error) => {
        console.error("Firestore:", error.code);
        primed[field] = true;
        emit();
      },
    ),
  );
  return () => stops.forEach((stop) => stop());
}

export function watchMessages(cid, onMessages) {
  return onSnapshot(
    query(collection(db, "conversations", cid, "messages"), orderBy("createdAt", "desc"), limit(200)),
    (snap) => onMessages(snap.docs.map(read).reverse()),
    (error) => console.error("Firestore:", error.code),
  );
}

// me: { uid, name, photo }. Para conversa nova (só paciente inicia): newWith = id do profissional.
export async function sendMessage({ cid, me, role, text, newWith }) {
  const body = String(text).trim().slice(0, 2000);
  if (!body) return;
  const convoRef = doc(db, "conversations", cid);
  const batch = writeBatch(db);
  const base = { lastMessage: body.slice(0, 200), lastMessageAt: serverTimestamp(), lastSenderId: me.uid };
  if (newWith) {
    batch.set(convoRef, {
      patientId: me.uid,
      professionalId: newWith,
      patientName: String(me.name || "Paciente").slice(0, 120),
      patientPhoto: me.photo || "",
      patientPhone: me.sharePhone || "",
      patientQuiz: me.shareQuiz || "",
      ...base,
      patientReadAt: serverTimestamp(),
      professionalReadAt: null,
    });
  } else if (role === "patient") {
    batch.update(convoRef, {
      ...base,
      patientName: String(me.name || "Paciente").slice(0, 120),
      patientPhoto: me.photo || "",
      patientPhone: me.sharePhone || "",
      patientQuiz: me.shareQuiz || "",
      patientReadAt: serverTimestamp(),
    });
  } else {
    batch.update(convoRef, { ...base, professionalReadAt: serverTimestamp() });
  }
  batch.set(doc(collection(convoRef, "messages")), {
    senderId: me.uid,
    text: body,
    createdAt: serverTimestamp(),
  });
  await batch.commit();
}

// O paciente escolhe o que o profissional vê: telefone e respostas do questionário ('' = não compartilha).
export function updateShare(cid, { phone, quiz }) {
  return updateDoc(doc(db, "conversations", cid), {
    patientPhone: phone || "",
    patientQuiz: quiz || "",
  });
}

export function markRead(cid, role) {
  return updateDoc(doc(db, "conversations", cid), {
    [role === "patient" ? "patientReadAt" : "professionalReadAt"]: serverTimestamp(),
  });
}

const profileCache = new Map();
// Nome e foto da outra pessoa da conversa.
export async function otherParty(conversation, uid) {
  if (uid === conversation.professionalId) {
    return { name: conversation.patientName || "Paciente", photo: conversation.patientPhoto || "" };
  }
  const id = conversation.professionalId;
  if (!profileCache.has(id)) {
    let info = { name: "Profissional", photo: "" };
    try {
      const snap = await getDoc(doc(db, "professionals", id));
      if (snap.exists()) info = { name: snap.data().name || info.name, photo: snap.data().photo || "" };
    } catch (error) {
      console.error("Firestore:", error.code);
    }
    profileCache.set(id, info);
  }
  return profileCache.get(id);
}

const publicCache = new Map();
// Perfil público de um profissional (só existe para aprovados).
export async function professionalProfile(id) {
  if (!publicCache.has(id)) {
    let profile = null;
    try {
      const snap = await getDoc(doc(db, "professionals", id));
      if (snap.exists()) profile = { id, ...snap.data() };
    } catch (error) {
      console.error("Firestore:", error.code);
    }
    publicCache.set(id, profile);
  }
  return publicCache.get(id);
}

export async function deleteConversation(cid) {
  const convoRef = doc(db, "conversations", cid);
  const messages = await getDocs(collection(convoRef, "messages"));
  for (let start = 0; start < messages.docs.length; start += 400) {
    const batch = writeBatch(db);
    messages.docs.slice(start, start + 400).forEach((m) => batch.delete(m.ref));
    await batch.commit();
  }
  await deleteDoc(convoRef);
}

export async function deleteAllConversations(uid) {
  for (const field of ["patientId", "professionalId"]) {
    const snap = await getDocs(query(collection(db, "conversations"), where(field, "==", uid)));
    for (const convo of snap.docs) await deleteConversation(convo.id);
  }
}
