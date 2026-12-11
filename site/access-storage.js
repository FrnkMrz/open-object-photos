// Gemeinsamer Zugang der Bearbeiten- und Verwaltungsseite im selben Tab.
export const REPO_KEY = 'oop-upload-repo';
export const TOKEN_KEY = 'oop-github-token';

export function readAccess(key, storage) {
  try {
    return window[storage].getItem(key);
  } catch {
    return null;
  }
}

export function writeAccess(key, value, storage) {
  try {
    if (value === null) window[storage].removeItem(key);
    else window[storage].setItem(key, value);
  } catch {
    // Der Zugang funktioniert in der aktuellen Seite auch ohne Webspeicher.
  }
}

export function readLogin(key) {
  return readAccess(key, 'sessionStorage') ?? readAccess(key, 'localStorage');
}
