import { initializeApp } from 'firebase/app';
import { getFirestore } from 'firebase/firestore';

const firebaseConfig = {
  apiKey: "AIzaSyAcvH_T4TrqRMpC0Xs2QIBPHtBnchx51R4",
  authDomain: "sim-implant-ok-23301.firebaseapp.com",
  projectId: "sim-implant-ok-23301",
  storageBucket: "sim-implant-ok-23301.firebasestorage.app",
  messagingSenderId: "1020501009693",
  appId: "1:1020501009693:web:50eb6dbb0f8638c879adf4",
  measurementId: "G-DQTX2V686C"
};

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
import { initializeApp } from 'firebase/app';
import { getFirestore } from 'firebase/firestore';
import { getMessaging } from 'firebase/messaging';

const firebaseConfig = {
  // BIARKAN CONFIG FIREBASE KAMU YANG SUDAH ADA DI SINI
};

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
export const messaging = typeof window !== 'undefined' ? getMessaging(app) : null;
