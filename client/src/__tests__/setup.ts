if (typeof Element !== "undefined" && typeof Element.prototype.animate === "function") {
  const originalAnimate = Element.prototype.animate;
  Element.prototype.animate = function patchedAnimate(
    this: Element,
    ...args: Parameters<Element["animate"]>
  ) {
    const animation = originalAnimate.apply(this, args);
    // Happy-DOM rejects animation.finished on cancel() even when callers use onfinish callbacks.
    animation?.finished?.catch(() => {});
    return animation;
  };
}
