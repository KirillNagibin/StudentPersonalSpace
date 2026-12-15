import { initializeApp } from "https://www.gstatic.com/firebasejs/11.7.1/firebase-app.js";
import {
    getAuth,
    signInWithEmailAndPassword,
    createUserWithEmailAndPassword,
    onAuthStateChanged,
    signOut
} from "https://www.gstatic.com/firebasejs/11.7.1/firebase-auth.js";
import {
    getFirestore,
    doc,
    getDoc,
    setDoc,
    updateDoc,
    onSnapshot,
    collection,
    getDocs,
    query,
    deleteField,
    arrayUnion,
    arrayRemove
} from "https://www.gstatic.com/firebasejs/11.7.1/firebase-firestore.js";

// Не изменяйте URL бэкенда, это рабочий мост для Google Drive
export const GAS_WEB_APP_URL = "https://script.google.com/macros/s/AKfycbz7hUIukrWtA9UMgZ4MLasmfStAtJhQkzseGJFMQi1LvufeGSLrkTAFcoHSMFe4E0arbQ/exec";

const firebaseConfig = {
    apiKey: "AIzaSyDaCvmskTUDJIVHY-u8KNVcQLuqkW88VlI",
    authDomain: "personalstudentpage.firebaseapp.com",
    projectId: "personalstudentpage",
    storageBucket: "personalstudentpage.firebasestorage.app",
    messagingSenderId: "901738222665",
    appId: "1:901738222665:web:82a8104bb77a888a96db98"
};

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);

export const secondaryApp = initializeApp(firebaseConfig, "SecondaryApp");
export const secondaryAuth = getAuth(secondaryApp);

export {
    signInWithEmailAndPassword,
    createUserWithEmailAndPassword,
    onAuthStateChanged,
    signOut,
    doc,
    getDoc,
    setDoc,
    updateDoc,
    onSnapshot,
    collection,
    getDocs,
    query,
    deleteField,
    arrayUnion,
    arrayRemove
};
