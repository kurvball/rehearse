export function disableKeepingFocus(button: HTMLElement): void {
  button.setAttribute('aria-disabled', 'true');
}

export function enableAgain(button: HTMLElement): void {
  button.removeAttribute('aria-disabled');
}
