import { Alert, Platform, ToastAndroid } from 'react-native'
import { formatError } from '@/utils/format-error'

/** Surface a failed wallet or RPC action to the user instead of leaving it in the console. */
export function showError(title: string, error: unknown) {
  const message = `${title}: ${formatError(error)}`
  if (Platform.OS === 'android') {
    ToastAndroid.show(message, ToastAndroid.LONG)
  } else {
    Alert.alert(title, formatError(error))
  }
}
