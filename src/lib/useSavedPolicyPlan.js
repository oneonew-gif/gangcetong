import { useEffect, useState } from 'react';
import { getPlanState } from './api.js';

export function useSavedPolicyPlan(enabled) {
  const [state, setState] = useState(undefined);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    getPlanState(controller.signal, true)
      .then(data => {
        if (!controller.signal.aborted) setState(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setState(null);
      });
    return () => controller.abort();
  }, [enabled]);
  return state;
}
