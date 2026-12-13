import { Tail, findRollout, uuid } from './telemetry.mjs';

const maxVisible = 20;
const maxConcurrent = 2;
const maxHistoryKeys = 8192;
const readBudget = 512 * 1024;
const refreshMs = 5_000;
const retryMs = 30_000;

function localId(value) {
  return typeof value === 'string' && uuid.test(value) ? value.toLowerCase() : null;
}

// No totals, quotas, file paths or conversation content cross the sidebar bridge.
function sidebarRow(id, snapshot) {
  if (!snapshot) return null;
  const { model, effort, state, stateAt } = snapshot;
  if (!model && !state) return null;
  return {
    id,
    model: model ?? null,
    modelAt: snapshot.modelAt ?? null,
    effort: effort ?? null,
    state: state ?? null,
    stateAt: stateAt ?? null
  };
}

export class SidebarReader {
  #entries = new Map();
  #queue = [];
  #running = 0;

  constructor({root, now = () => performance.now(),permit} = {}) {
    this.root = root;
    this.now = now;
    this.permit=permit;
  }

  clear() {
    this.#queue.length = 0;
    for (const entry of this.#entries.values()) entry.controller.abort();
    this.#entries.clear();
  }

  // Each pulse permits one bounded read per due row. Nothing runs on a timer.
  poll(ids, selectedId, snapshot) {
    const visible = new Set();
    if (Array.isArray(ids)) {
      for (const value of ids.slice(0, maxVisible)) {
        const id = localId(value);
        if (id) visible.add(id);
      }
    }
    const selected = localId(selectedId);
    this.#queue.length = 0;
    for (const [id, entry] of this.#entries) {
      if (!visible.has(id) || id === selected) {
        entry.controller.abort();
        this.#entries.delete(id);
      }
    }

    const now = this.now();
    const rows = [];
    for (const id of visible) {
      if (id === selected) {
        const row = sidebarRow(id, snapshot);
        if (row) rows.push(row);
        continue;
      }
      let entry = this.#entries.get(id);
      if (!entry) {
        entry = {id, controller:new AbortController(), due:0, busy:false, tail:null, row:null};
        this.#entries.set(id, entry);
      }
      if (!entry.busy && entry.due <= now) this.#queue.push(entry);
      if (entry.row) rows.push(entry.row);
    }
    this.#pump();
    return rows;
  }

  #pump() {
    while (this.#running < maxConcurrent && this.#queue.length) {
      const entry = this.#queue.shift();
      entry.busy = true;
      this.#running++;
      this.#refresh(entry).finally(() => {
        entry.busy = false;
        this.#running--;
        this.#pump();
      });
    }
  }

  async #refresh(entry) {
    const {id, controller} = entry;
    try {
      if (!entry.tail) {
        const file = await findRollout(id, this.root, controller.signal);
        if (controller.signal.aborted) return;
        if (this.permit && await this.permit()!==true) throw Error('PRIVACY_REQUIRED');
        if (controller.signal.aborted) return;
        entry.tail = new Tail(file, id, {metadataOnly:true});
      }
      const snapshot = await entry.tail.refresh(readBudget,null,controller.signal);
      if (controller.signal.aborted) return;
      if (this.permit && await this.permit()!==true) throw Error('PRIVACY_REQUIRED');
      if (controller.signal.aborted) return;
      const ledger = entry.tail.ledger;
      // Keep no account window history or project paths for background threads.
      ledger.rates.clear();
      ledger.project = null;
      // Never approximate deduplication by evicting keys from a long history.
      // The primary reader remains available when this thread is opened.
      if (ledger.responses.size + ledger.pastTurns.size > maxHistoryKeys) {
        entry.row = null;
        entry.tail = null;
        entry.due = Infinity;
        return;
      }
      entry.row = sidebarRow(id, snapshot);
      entry.due = entry.tail.caughtUp ? this.now() + refreshMs : 0;
    } catch {
      // Identity mismatches and IO errors invalidate this one view immediately.
      entry.tail = null;
      entry.row = null;
      entry.due = this.now() + retryMs;
    }
  }
}
