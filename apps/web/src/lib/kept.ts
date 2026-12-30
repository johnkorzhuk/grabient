/** `make`'s answer for each text, kept while the isolate or the tab lives, the oldest going first past `most`. For an
    answer the text alone decides and nobody changes: the same object is given to everyone who asks. */
export function keptBy<T>(most: number, make: (text: string) => T): (text: string) => T {
  const kept = new Map<string, T>();
  return text => {
    let made = kept.get(text);
    if (made === undefined && !kept.has(text)) {
      made = make(text);
      if (kept.size >= most) kept.delete(kept.keys().next().value!);
      kept.set(text, made);
    }
    return made as T;
  };
}
