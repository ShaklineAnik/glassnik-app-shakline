import { Alert, AlertButton, Platform } from 'react-native';

// Drop-in for Alert.alert. In the web build Alert.alert shows nothing, so a
// confirmation never appears and its buttons never run. On web this uses the
// browser's own dialogs instead; native is unchanged.
//  - no buttons or one button: window.alert, then that button's action
//  - one action plus a cancel: window.confirm
//  - several actions (an options menu): window.prompt with a numbered list
// Without a 'cancel' style, two buttons follow the native order: first = cancel.
export function appAlert(title: string, message?: string, buttons?: AlertButton[]): void {
  if (Platform.OS !== 'web') {
    // Android: the back button or a tap outside closes the dialog (it counts
    // as Cancel). Android also shows at most three buttons, so a menu must
    // never rely on a hidden Cancel to be closable.
    const cancelBtn = buttons?.find((b) => b.style === 'cancel');
    Alert.alert(title, message, buttons, {
      cancelable: true,
      onDismiss: () => cancelBtn?.onPress?.(),
    });
    return;
  }
  const text = message ? `${title}\n\n${message}` : title;
  if (!buttons || buttons.length <= 1) {
    window.alert(text);
    buttons?.[0]?.onPress?.();
    return;
  }
  const cancel =
    buttons.find((b) => b.style === 'cancel') ?? (buttons.length === 2 ? buttons[0] : undefined);
  const actions = buttons.filter((b) => b !== cancel);
  if (actions.length === 1) {
    if (window.confirm(text)) actions[0].onPress?.();
    else cancel?.onPress?.();
    return;
  }
  const menu = actions.map((b, i) => `${i + 1}. ${b.text ?? ''}`).join('\n');
  const answer = window.prompt(`${text}\n\n${menu}\n\nType a number:`);
  const picked = answer ? actions[Number.parseInt(answer, 10) - 1] : undefined;
  if (picked) picked.onPress?.();
  else cancel?.onPress?.();
}