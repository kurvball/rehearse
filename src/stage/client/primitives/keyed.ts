const drawing: Map<string, HTMLElement[]>[] = [];

export function noteKeyed(key: string, el: HTMLElement): void {
  for (const drawn of drawing) drawn.set(key, [...(drawn.get(key) ?? []), el]);
}

export function drawnByKey(draw: () => void): Map<string, HTMLElement[]> {
  const drawn = new Map<string, HTMLElement[]>();
  drawing.push(drawn);
  try {
    draw();
  } finally {
    drawing.splice(drawing.indexOf(drawn), 1);
  }
  return drawn;
}
