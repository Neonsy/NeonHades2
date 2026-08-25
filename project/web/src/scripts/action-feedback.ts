let pressed: { element: HTMLElement; pointerId: number; x: number; y: number } | undefined;

const clearPress = (): void => {
    pressed?.element.removeAttribute('data-action-pressed');
    pressed = undefined;
};

const onPointerDown = (event: PointerEvent): void => {
    if (event.pointerType === 'mouse' || !event.isPrimary || !(event.target instanceof Element)) return;
    clearPress();
    const control = event.target.closest<HTMLElement>(
        "a[href], button, summary, input, select, textarea, [role='button'], .checklist label, .guide-checklist label"
    );
    const element = control?.matches('.checklist input, .guide-checklist input')
        ? control.closest<HTMLElement>('label')
        : control;
    if (!element || element.matches(':disabled, [aria-disabled="true"]') || element.querySelector(':disabled')) return;
    element.setAttribute('data-action-pressed', '');
    pressed = { element, pointerId: event.pointerId, x: event.clientX, y: event.clientY };
};

const onPointerMove = (event: PointerEvent): void => {
    if (pressed?.pointerId === event.pointerId && Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) > 8)
        clearPress();
};

document.addEventListener('pointerdown', onPointerDown, { passive: true });
document.addEventListener('pointermove', onPointerMove, { passive: true });
document.addEventListener('pointerup', clearPress, { passive: true });
document.addEventListener('pointercancel', clearPress, { passive: true });
document.addEventListener('scroll', clearPress, { capture: true, passive: true });
document.addEventListener('visibilitychange', clearPress);
window.addEventListener('blur', clearPress);
window.addEventListener('pagehide', clearPress);
