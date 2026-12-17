// Off-screen JCEF leaves KeyboardEvent.code empty, but Excalidraw matches shortcuts such as Shift+Alt+D on it.
// Punctuation is left out because its key codes depend on the keyboard layout.
export function fillMissingKeyCode(event: KeyboardEvent) {
  if (event.code) return;

  const character = String.fromCharCode(event.keyCode);
  const code = /[A-Z]/.test(character) ? `Key${character}` : /[0-9]/.test(character) ? `Digit${character}` : null;
  if (code) Object.defineProperty(event, "code", { value: code });
}
