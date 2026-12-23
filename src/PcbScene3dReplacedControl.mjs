/**
 * Keeps the keyboard focus on a control whose own action renders the panel
 * around it again.
 */
export class PcbScene3dReplacedControl {
    /**
     * Runs an action and focuses the control that took the place of the used
     * one, when the used one had the focus.
     * @param {{ control: any, container: any, selector: string, action: () => void }} options Used control, its panel, the selector of its successor, and the action.
     * @returns {void}
     */
    static use({ control, container, selector, action }) {
        const hadFocus = control?.ownerDocument?.activeElement === control
        const showsRing = Boolean(control?.matches?.(':focus-visible'))
        action()
        if (!hadFocus || container?.contains?.(control)) return

        container?.querySelector?.(selector)?.focus?.({
            preventScroll: true,
            focusVisible: showsRing
        })
    }
}
