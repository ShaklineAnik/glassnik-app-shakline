import { Alert, AlertButton, Platform } from 'react-native';

// Drop-in for Alert.alert. In the web build Alert.alert shows nothing, so a
// confirmation never appears and its buttons never run. On web this uses the
// browser's own dialogs instead; native is unchanged.
export function appAlert(title: string, message?: string, buttons?: AlertButton[]): void {
  if (Platform.OS !== 'web') {
    Alert.alert(title, message, buttons);
    return;
  }
  const text = message ? `${title}\n\n${message}` : title;
  if (!buttons || buttons.length <= 1) {
    window.alert(text);
    buttons?.[0]?.onPress?.();
    return;
  }
  const cancel = buttons.find((b) => b.style === 'cancel');
  const action = buttons.find((b) => b.style !== 'cancel') ?? buttons[buttons.length - 1];
  if (window.confirm(text)) action.onPress?.();
  else cancel?.onPress?.();
}