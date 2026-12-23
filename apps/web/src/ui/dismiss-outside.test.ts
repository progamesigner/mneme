import { expect, test } from "vitest";
import { dismissOutside } from "./dismiss-outside";

const node = (...inside: unknown[]) => {
  const self = {
    contains: (other: unknown) => other === self || inside.includes(other),
  };
  return self as unknown as Node;
};

test.each([
  ["pointerdown", 1],
  ["focusin", 0],
])(
  "%s closes a tip only from outside it, until it is cleaned up",
  (type, onPanel) => {
    const root = new EventTarget();
    const send = (target: Node) =>
      root.dispatchEvent(
        Object.defineProperty(new Event(type), "target", { value: target }),
      );
    const button = node();
    const link = node();
    const tip = node(link);
    const panel = node(button, tip, link);
    const list = node();
    let closed = 0;
    const stop = dismissOutside(root, [button, tip], () => {
      closed++;
    });
    send(button);
    send(tip);
    send(link);
    expect(closed).toBe(0);
    // Focus lands on the panel around the tip when the tip's own text is pressed; a press there is outside.
    send(panel);
    expect(closed).toBe(onPanel);
    send(list);
    expect(closed).toBe(onPanel + 1);
    stop();
    send(list);
    expect(closed).toBe(onPanel + 1);
  },
);
