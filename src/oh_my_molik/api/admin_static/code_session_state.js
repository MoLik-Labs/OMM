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
      return {
        get volatile() {
          return volatile;
        },
        read(id) {
          const key = `fcc.code.${id}`;
          if (!snapshots.has(key)) {
            let text = "{}";
            try {
              text = JSON.stringify(decode(storage().getItem(key)));
            } catch {
              volatile = true;
            }
            snapshots.set(key, text);
          }
          // Callers mutate their own copy before writing; never leak queue references.
          return decode(snapshots.get(key));
        },
        write(id, value) {
          const key = `fcc.code.${id}`;
          const text = JSON.stringify(value);
          snapshots.set(key, text);
          try {
            storage().setItem(key, text);
          } catch {
            volatile = true;
            // Avoid restoring a superseded pending command/draft after quota failure.
            // SecurityError may prevent removal too; this page still uses its memory copy.
            try {
              storage().removeItem(key);
            } catch {
              /* unavailable storage */
            }
          }
        },
      };
    },
  };
})();
