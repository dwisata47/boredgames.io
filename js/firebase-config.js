export const firebaseConfig = {
  apiKey: "AIzaSyCVVgCw4pgJtenF4tfZTggdXoUGzsuJGe4",
  authDomain: "boardgames-cebf8.firebaseapp.com",
  databaseURL: "https://boardgames-cebf8-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "boardgames-cebf8",
  storageBucket: "boardgames-cebf8.firebasestorage.app",
  messagingSenderId: "268695589004",
  appId: "1:268695589004:web:bdfdb9ce63a0579ca22ba9",
  measurementId: "G-PKQ4E5YNPY"
};

export function isFirebaseConfigured() {
  return (
    Boolean(firebaseConfig.apiKey) &&
    !firebaseConfig.apiKey.startsWith("ISI_") &&
    Boolean(firebaseConfig.databaseURL) &&
    !firebaseConfig.databaseURL.includes("ISI_PROJECT_ID")
  );
}
