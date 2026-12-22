import { Tail, findRollout, uuid } from './telemetry.mjs';

const maxVisible = 20;
const maxConcurrent = 2;
const maxHistoryKeys = 8192;
const readBudget = 512 * 1024;
const refreshMs = 5_000;
const retryMs = 30_000;
const cacheMs = 60_000;
const maxCached = 12;

function localId(value) {
  return typeof value === 'string' && uuid.test(value) ? value.toLowerCase() : null;
}

// Only a current context pair, never cumulative usage, paths or conversation content.
function recent(state,at) {
  const age=Date.now()-Date.parse(at);
  return (state==='started' || state==='running') && age>=0 && age<15*60_000;
}
function sidebarRow(id, snapshot) {
  if (!snapshot) return null;
  const { model, effort, state, stateAt } = snapshot;
  if (!model && !state) return null;
  const {tokens,capacity,at}=snapshot.context??{};
  const valid=Number.isSafeInteger(tokens) && tokens>=0 && Number.isSafeInteger(capacity) && capacity>0;
  const activity=(state==='started' || state==='running') && Date.parse(at)>Date.parse(stateAt)?at:stateAt;
  return Object.freeze({
    contextPct:valid?Math.round(1000*tokens/capacity)/10:null,
    contextTokens:valid?tokens:null,contextCapacity:valid?capacity:null,
    running:recent(state,activity),
    id,
    model: model ?? null,
    modelAt: snapshot.modelAt ?? null,
    effort: effort ?? null,
    state: state ?? null,
    stateAt: activity ?? null
  });
}

export class SidebarReader {
  #entries = new Map();
  #recent = new Map();
  #queue = [];
  #running = new Set();
  #context = true;

  constructor({root, now = () => performance.now(),permit} = {}) {
    this.root = root;
    this.now = now;
    this.permit=permit;
  }

  clear() {
    this.#queue.length = 0;
    for (const entry of this.#entries.values()) entry.controller.abort();
    this.#entries.clear();
    this.#recent.clear();
  }

  // Idle pulses drop all readers (including paths and deduplication keys).
  // Only completed metadata may survive a hover change. Moving the mouse
  // never extends its original deadline, even on a cache hit.
  #retire(visible, selected, now) {
    this.#queue.length = 0;
    for (const [id, item] of this.#recent) {
      if (id === selected || item.until <= now) this.#recent.delete(id);
    }
    for (const [id, entry] of this.#entries) {
      if (id !== selected && visible?.has(id)) continue;
      entry.controller.abort();
      this.#entries.delete(id);
      if (id === selected || !entry.row || entry.until <= now) continue;
      this.#recent.set(id, {row:entry.row, until:entry.until});
      if (this.#recent.size > maxCached) this.#recent.delete(this.#recent.keys().next().value);
    }
  }

  idle() {
    this.#retire(null, null, this.now());
  }

  // The runner reads at most one row. Let its first chunk wake the heartbeat,
  // including a terminal miss, without spinning when the row is already fresh.
  pending(id) {
    const entry = this.#entries.get(localId(id));
    if (!entry) return null;
    return entry.busy || (this.#queue.includes(entry) ? Promise.race(this.#running) : null);
  }

  // Each pulse permits one bounded read per due row. Nothing runs on a timer.
  poll(ids, selectedId, snapshot, context=true) {
    if (context!==this.#context) {
      this.clear();
      this.#context=context;
    }
    const visible = new Set();
    if (Array.isArray(ids)) {
      for (const value of ids.slice(0, maxVisible)) {
        const id = localId(value);
        if (id) visible.add(id);
      }
    }
    const selected = localId(selectedId);
    const now = this.now();
    this.#retire(visible, selected, now);
    const rows = [];
    for (const id of visible) {
      if (id === selected) {
        const row = sidebarRow(id, snapshot);
        if (row) rows.push(row);
        continue;
      }
      let entry = this.#entries.get(id);
      if (!entry) {
        const cached = this.#recent.get(id);
        this.#recent.delete(id);
        entry = {id, controller:new AbortController(), due:cached ? Math.min(now + refreshMs, cached.until) : 0,
          busy:null, tail:null, row:cached?.row ?? null, until:cached?.until ?? 0};
        this.#entries.set(id, entry);
      }
      if (entry.until <= now) entry.row = null;
      if (!entry.busy && entry.due <= now) this.#queue.push(entry);
      if (entry.row) {
        const row=entry.row;
        rows.push(row.running && !recent(row.state,row.stateAt)?{...row,running:false}:row);
      }
    }
    this.#pump();
    return rows;
  }

  #pump() {
    while (this.#running.size < maxConcurrent && this.#queue.length) {
      const entry = this.#queue.shift();
      entry.busy = this.#refresh(entry).finally(() => {
        this.#running.delete(entry.busy);
        entry.busy = null;
        this.#pump();
      });
      this.#running.add(entry.busy);
    }
  }

  async #refresh(entry) {
    const {id, controller} = entry;
    try {
      if (entry.tail && await entry.tail.follow(this.root,controller.signal)) {
        if (this.permit && await this.permit()!==true) throw Error('PRIVACY_REQUIRED');
      }
      if (!entry.tail) {
        const file = await findRollout(id, this.root, controller.signal);
        if (controller.signal.aborted) return;
        if (this.permit && await this.permit()!==true) throw Error('PRIVACY_REQUIRED');
        if (controller.signal.aborted) return;
        entry.tail = new Tail(file, id, {metadataOnly:true,sidebarContext:this.#context});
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
      entry.until = this.now() + cacheMs;
      entry.due = entry.tail.caughtUp ? this.now() + refreshMs : 0;
    } catch {
      // Identity mismatches and IO errors invalidate this one view immediately.
      entry.tail = null;
      entry.row = null;
      entry.due = this.now() + retryMs;
    }
  }
}
