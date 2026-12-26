// Per-page command/draft state. Persistence is best effort, never the delivery queue.
(() => {
  "use strict";
  window.OmmCodeSessionState = {
    create(storage = () => window.sessionStorage) {
      const snapshots = new Map();
      let volatile = false;
      function decode(text) {
        try {
          const value = JSON.parse(text);
          return value && typeof value === "object" && !Array.isArray(value)
            ? value
            : {};
        } catch {
          return {};
        }
      }
      function summarize(value) {
        return Object.freeze({
          hasPending: !!value.pending,
          operationId:
            typeof value.pending?.operation_id === "string"
              ? value.pending.operation_id
              : null,
        });
      }
      function snapshot(id) {
        const key = `fcc.code.${id}`;
        if (!snapshots.has(key)) {
          let value = {};
          try {
            value = decode(storage().getItem(key));
          } catch {
            volatile = true;
          }
          snapshots.set(key, {
            text: JSON.stringify(value),
            summary: summarize(value),
          });
        }
        return snapshots.get(key);
      }
      return {
        get volatile() {
          return volatile;
        },
        read(id) {
          // Callers mutate their own copy before writing; never leak queue references.
          return decode(snapshot(id).text);
        },
        summary(id) {
          const entry = snapshot(id);
          // Stream/control updates need two scalars, not a full draft/command parse.
          // Decode the serialized snapshot once so caller mutation/toJSON cannot
          // make metadata disagree with the state actually saved for delivery.
          entry.summary ||= summarize(decode(entry.text));
          return entry.summary;
        },
        write(id, value) {
          const key = `fcc.code.${id}`;
          const text = JSON.stringify(value);
          snapshots.set(key, { text, summary: null });
          try {
            storage().setItem(key, text);
          } catch {
            volatile = true;
            // Avoid restoring a superseded pending command/draft after quota failure.
            try {
              storage().removeItem(key);
            } catch {
              /* unavailable storage */
            }
          }
        },
        forget(id) {
          const key = `fcc.code.${id}`;
          // Release large text, but retain a small tombstone in this page: if
          // storage refuses removal, a later read must not resurrect old work.
          snapshots.set(key, { text: "{}", summary: summarize({}) });
          try {
            storage().removeItem(key);
          } catch {
            volatile = true;
          }
        },
      };
    },
  };
})();
