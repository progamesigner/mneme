import { onBeforeUnmount, onMounted } from "vue";

// Listens to each target while the component is mounted.
export function useListeners(
  list: () => readonly (readonly [
    target: EventTarget,
    type: string,
    listener: (event: never) => void,
  ])[],
) {
  let bound: ReturnType<typeof list> = [];
  onMounted(() => {
    bound = list();
    for (const [target, type, listener] of bound)
      target.addEventListener(type, listener as EventListener);
  });
  onBeforeUnmount(() => {
    for (const [target, type, listener] of bound)
      target.removeEventListener(type, listener as EventListener);
  });
}
