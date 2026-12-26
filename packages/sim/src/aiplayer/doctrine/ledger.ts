// The spending ledger (docs/plans/2050-ai-roster.md section 3, task R3). Spending is first come, first served; the ledger holds money back for ordered claims before an army
// team may train. This file is the mechanism only: the claims themselves are made by later tasks (E3 harvester replacement, E4 power, B1 the saving of a tech structure or upgrade),
// read from the roster index so they hold for any faction. With the `ledger` feature off nothing here is called, and nothing here is hashed.
//
// Order of claims (a lower rank is served first):
//   1 `gatherer`  replacing a lost harvester or supply centre
//   2 `power`     power ahead of what queued production will draw
//   3 `saving`    a tech structure, superweapon or upgrade the AI is saving for
//   (army)        every other order, which is held back while a claim of rank 1 to 3 it does not belong to is unaffordable
//
// Integer arithmetic only, claims in id order: the same on every machine.

import type { HashWriter } from '../../contracts';
import { persistClasses } from '../../persist/registry';

export type ClaimKind = 'gatherer' | 'power' | 'saving';
export const CLAIM_RANK: Readonly<Record<ClaimKind, number>> = { gatherer: 1, power: 2, saving: 3 };
const CLAIM_KINDS: readonly ClaimKind[] = ['gatherer', 'power', 'saving'];

export interface Claim {
  id: number;
  kind: ClaimKind;
  /** The template whose order settles the claim: an order for it is never held back by this claim or any later one. */
  template: string;
  /** Credits held back. */
  amount: number;
  /** Tick the claim was made. */
  since: number;
  /** Tick at which the claim lapses on its own (a claim nobody renews is no longer wanted); 0 = never. */
  until: number;
}

export class Ledger {
  claims: Claim[] = [];
  private nextId = 1;

  /** Makes a claim and returns its id. A second claim of the same kind and template replaces the first (the want is renewed, not doubled). */
  claim(kind: ClaimKind, template: string, amount: number, tick: number, until = 0): number {
    this.releaseFor(kind, template);
    const id = this.nextId++;
    this.claims.push({ id, kind, template, amount, since: tick, until });
    return id;
  }
  /** The claim is afforded or no longer wanted. */
  release(id: number): void {
    const i = this.claims.findIndex((c) => c.id === id);
    if (i >= 0) this.claims.splice(i, 1);
  }
  releaseFor(kind: ClaimKind, template: string): void {
    this.claims = this.claims.filter((c) => !(c.kind === kind && c.template === template));
  }
  /** Drops claims whose time has run out. */
  expire(tick: number): void {
    if (this.claims.some((c) => c.until !== 0 && tick >= c.until)) this.claims = this.claims.filter((c) => c.until === 0 || tick < c.until);
  }

  /**
   * Credits held back from an order for `template`: the claims ranked ahead of it. An order that settles a claim (its template is the claim's) is ranked at that claim, so it
   * is held back only by claims before it; any other order is army and is held back by all of them.
   */
  reservedAgainst(template: string): number {
    let rank = CLAIM_RANK.saving + 1;
    for (const c of this.claims) if (c.template === template) rank = Math.min(rank, CLAIM_RANK[c.kind]);
    let sum = 0;
    for (const c of this.claims) if (CLAIM_RANK[c.kind] < rank && c.template !== template) sum += c.amount;
    return sum;
  }
  /** True when paying `cost` for `template` out of `money` would eat into credits held for a claim ahead of it. */
  holdsBack(template: string, cost: number, money: number): boolean {
    const reserved = this.reservedAgainst(template);
    return reserved > 0 && money - cost < reserved;
  }

  writeHash(h: HashWriter): void {
    h.u32(this.nextId);
    h.u32(this.claims.length);
    for (const c of this.claims) { // creation order, which is id order
      h.u32(c.id);
      h.u8(CLAIM_KINDS.indexOf(c.kind));
      h.str(c.template);
      h.i32(c.amount);
      h.u32(c.since);
      h.u32(c.until);
    }
  }
}

persistClasses(Ledger);
