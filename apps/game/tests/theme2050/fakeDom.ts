// A small stand-in for the browser's document (WP-4F tests): enough of `createElement`, children, classes, attributes, style and events for the HTML UI's plain-DOM views
// (StartScreen, EndScreen, ControlBar) to be built and asked what they drew. Not a DOM: no layout, no selectors beyond what the tests use.

export class FakeElement {
  readonly children: FakeElement[] = [];
  parent: FakeElement | null = null;
  className = '';
  id = '';
  type = '';
  title = '';
  hidden = false;
  disabled = false;
  width = 0;
  height = 0;
  private text = '';
  readonly dataset: Record<string, string> = {};
  readonly attrs = new Map<string, string>();
  readonly listeners = new Map<string, ((e: unknown) => void)[]>();
  readonly style: Record<string, string> & { setProperty(k: string, v: string): void } = Object.assign(Object.create(null) as Record<string, string>, {
    setProperty(this: Record<string, string>, k: string, v: string) { this[k] = v; },
  });

  readonly classList = {
    toggle: (c: string, on?: boolean): void => {
      const set = new Set(this.className.split(/\s+/).filter(Boolean));
      const want = on ?? !set.has(c);
      if (want) set.add(c); else set.delete(c);
      this.className = [...set].join(' ');
    },
    contains: (c: string): boolean => this.className.split(/\s+/).includes(c),
  };

  constructor(readonly tagName: string) {}

  append(...kids: (FakeElement | string)[]): void {
    for (const k of kids) {
      const node = typeof k === 'string' ? Object.assign(new FakeElement('#text'), { textContent: k }) : k;
      node.parent = this;
      this.children.push(node);
    }
  }

  replaceChildren(...kids: (FakeElement | string)[]): void { this.children.length = 0; this.append(...kids); }
  insertBefore(node: FakeElement, before: FakeElement | null): FakeElement {
    node.remove();
    const i = before === null ? -1 : this.children.indexOf(before);
    node.parent = this;
    if (i < 0) this.children.push(node); else this.children.splice(i, 0, node);
    return node;
  }
  remove(): void { if (this.parent !== null) { const i = this.parent.children.indexOf(this); if (i >= 0) this.parent.children.splice(i, 1); this.parent = null; } }
  get firstElementChild(): FakeElement | null { return this.children.find((c) => c.tagName !== '#text') ?? null; }
  get parentElement(): FakeElement | null { return this.parent; }
  addEventListener(type: string, fn: (e: unknown) => void): void { const l = this.listeners.get(type) ?? []; if (!l.includes(fn)) l.push(fn); this.listeners.set(type, l); }
  removeEventListener(type: string, fn: (e: unknown) => void): void { const l = this.listeners.get(type); if (l?.includes(fn)) l.splice(l.indexOf(fn), 1); }
  setAttribute(k: string, v: string): void { this.attrs.set(k, v); }
  getAttribute(k: string): string | null { return this.attrs.get(k) ?? null; }
  hasAttribute(k: string): boolean { return this.attrs.has(k); }
  removeAttribute(k: string): void { this.attrs.delete(k); }
  getContext(): null { return null; }
  getBoundingClientRect(): { left: number; top: number; right: number; bottom: number; width: number; height: number } { return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }; }
  /** `.class`, `[attr="value"]` or a tag name: the first descendant that matches (enough for the screens' own lookups). */
  querySelector(sel: string): FakeElement | null { return this.querySelectorAll(sel)[0] ?? null; }
  querySelectorAll(sel: string): FakeElement[] {
    const attr = /^\[([\w-]+)="([^"]*)"\]$/.exec(sel);
    const test = (e: FakeElement): boolean => (sel.startsWith('.') ? e.classList.contains(sel.slice(1)) : attr !== null ? e.attrs.get(attr[1] as string) === attr[2] : e.tagName === sel);
    const out: FakeElement[] = [];
    const walk = (e: FakeElement): void => { for (const c of e.children) { if (test(c)) out.push(c); walk(c); } };
    walk(this);
    return out;
  }
  focus(): void {}
  /** Runs the listeners of an event, as a click or a hover would. */
  fire(type: string, e: unknown = {}): void { for (const fn of this.listeners.get(type) ?? []) fn(e); }

  get textContent(): string { return this.tagName === '#text' ? this.text : this.children.map((c) => c.textContent).join(''); }
  set textContent(v: string) { if (this.tagName === '#text') this.text = v; else { this.children.length = 0; if (v !== '') this.append(v); } }

  /** Every descendant (depth first) whose class list has `cls`. */
  all(cls: string): FakeElement[] {
    const out: FakeElement[] = [];
    const walk = (e: FakeElement): void => { for (const c of e.children) { if (c.classList.contains(cls)) out.push(c); walk(c); } };
    walk(this);
    return out;
  }
}

/** Installs the stand-in as `globalThis.document` for the length of a test; returns the body and a function that takes it away again. */
export function installFakeDom(): { body: FakeElement; restore(): void } {
  const g = globalThis as unknown as { document?: unknown };
  const before = g.document;
  const body = new FakeElement('body');
  // the document's own listeners (a screen that hears a key wherever the focus is): `body.parent`, so `body.parent.fire(...)` sends them an event
  const page = new FakeElement('#document');
  body.parent = page;
  g.document = {
    createElement: (tag: string) => new FakeElement(tag), createElementNS: (_ns: string, tag: string) => new FakeElement(tag), body, documentElement: new FakeElement('html'),
    addEventListener: (type: string, fn: (e: unknown) => void) => page.addEventListener(type, fn),
    removeEventListener: (type: string, fn: (e: unknown) => void) => page.removeEventListener(type, fn),
  };
  return { body, restore: () => { g.document = before; } };
}
