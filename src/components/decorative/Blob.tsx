import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { colors } from '../../theme';

export type BlobVariant = 'flower' | 'circle' | 'petal';

export interface DecorativeBlobProps {
  /** Absolute positioning or transform styles applied to the blob container. */
  style?: StyleProp<ViewStyle>;
  /** Fill color for the blob; defaults to theme lilacMist. */
  color?: string;
  /** Fill opacity (0-1); defaults to 0.08. */
  opacity?: number;
  /** Width and height in dp; defaults to 200. */
  size?: number;
  /** Organic silhouette variant; defaults to 'petal'. */
  variant?: BlobVariant;
}

const BLOB_PATHS: Record<BlobVariant, string> = {
  // Soft asymmetric botanical petal silhouette
  petal:
    'M104 16 C144 18, 182 54, 180 102 C178 148, 138 184, 92 182 C48 180, 18 140, 22 96 C26 52, 64 14, 104 16 Z',
  // Gentle hand-cut organic circle-ish shape
  circle:
    'M98 18 C142 15, 184 48, 182 98 C180 146, 146 184, 98 182 C50 180, 16 144, 18 96 C20 48, 56 21, 98 18 Z',
  // Soft 5-lobe floral silhouette
  flower:
    'M100 18 C118 18, 128 36, 142 36 C158 36, 174 52, 168 70 C162 86, 180 96, 178 114 C176 132, 158 140, 152 156 C146 172, 124 180, 108 170 C94 162, 82 178, 64 170 C48 162, 46 142, 34 130 C20 116, 20 94, 34 82 C46 70, 38 48, 56 38 C72 28, 84 18, 100 18 Z',
};

/**
 * Faint decorative organic SVG blob for subtle paper-planner backgrounds.
 */
export function DecorativeBlob({
  style,
  color = colors.lilacMist,
  opacity = 0.08,
  size = 200,
  variant = 'petal',
}: DecorativeBlobProps) {
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.container, { width: size, height: size }, style]}
    >
      <Svg width={size} height={size} viewBox="0 0 200 200">
        <Path d={BLOB_PATHS[variant]} fill={color} fillOpacity={opacity} />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
  },
});

export default DecorativeBlob;
