import * as Haptics from 'expo-haptics';
import { Pressable } from 'react-native';

import { MOTION } from '../theme';

/**
 * Pressable with instant feedback: shrinks while held and fires a light
 * haptic on press-in. `style` may be a style or a ({ pressed }) => style
 * function, same as Pressable. Pass `haptic={false}` for rapid-fire controls.
 */
export default function Tap({
  style,
  pressedStyle,
  haptic = true,
  scale = MOTION.pressScale,
  onPressIn,
  disabled,
  ...rest
}) {
  return (
    <Pressable
      {...rest}
      disabled={disabled}
      onPressIn={(e) => {
        if (haptic && !disabled) {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
        }
        onPressIn?.(e);
      }}
      style={(state) => [
        typeof style === 'function' ? style(state) : style,
        state.pressed && !disabled && { transform: [{ scale }] },
        state.pressed && !disabled && pressedStyle,
      ]}
    />
  );
}
