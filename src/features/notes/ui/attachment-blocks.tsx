import { useEffect, useState } from 'react';
import { Image, Pressable, View } from 'react-native';
import type { Id, NoteAttachment } from '@/core/contracts';
import { useAction, useServices } from '@/core/services';
import { Button, Icon, IconButton, radius, space, Text, TOUCH, useTheme } from '@/design-system';

function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function ImageAttachmentCard({
  meta,
  onRemove,
  removing,
}: {
  meta: NoteAttachment;
  onRemove?: () => void;
  removing?: boolean;
}) {
  const { colors } = useTheme();
  const { attachments } = useServices();
  const [uri, setUri] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setFailed(false);
    void attachments.readImageDataUri(meta.id).then((r) => {
      if (!active) return;
      if (r.ok) {
        setUri(r.value);
        setFailed(false);
      } else {
        setFailed(true);
      }
    });
    return () => {
      active = false;
    };
  }, [attachments, meta.id, meta.sha256, attempt]);

  const ratio =
    meta.width && meta.height && meta.width > 0 && meta.height > 0
      ? Math.max(0.55, Math.min(2.2, meta.width / meta.height))
      : 4 / 3;

  return (
    <View
      style={{
        borderRadius: radius.md,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.elevated,
        overflow: 'hidden',
      }}
    >
      <View
        style={{
          width: '100%',
          aspectRatio: ratio,
          maxHeight: 360,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: colors.surfaceAlt,
        }}
      >
        {uri ? (
          <Image
            source={{ uri }}
            resizeMode="contain"
            accessibilityLabel={`Image attachment ${meta.fileName}`}
            style={{ width: '100%', height: '100%' }}
          />
        ) : failed ? (
          <View style={{ alignItems: 'center', gap: space.s2, padding: space.s4 }}>
            <Icon name="alert-circle" color="danger" />
            <Text variant="bodySmall" color="textMuted">
              Could not decrypt {meta.fileName}
            </Text>
            <Button kind="ghost" title="Retry" onPress={() => setAttempt((a) => a + 1)} />
          </View>
        ) : (
          <View style={{ alignItems: 'center', gap: space.s2, padding: space.s4 }}>
            <Icon name="image" color="textMuted" />
            <Text variant="caption" color="textMuted">
              Loading image…
            </Text>
          </View>
        )}
        {onRemove && (
          <View
            style={{
              position: 'absolute',
              top: space.s2,
              right: space.s2,
              borderRadius: radius.pill,
              backgroundColor: colors.bg,
              borderWidth: 1,
              borderColor: colors.border,
            }}
          >
            <IconButton
              icon="trash-2"
              label={`Remove ${meta.fileName}`}
              disabled={!!removing}
              onPress={onRemove}
            />
          </View>
        )}
      </View>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingHorizontal: space.s3,
          paddingVertical: space.s2,
          borderTopWidth: 1,
          borderColor: colors.border,
        }}
      >
        <Text variant="caption" color="textMuted" numberOfLines={1} style={{ flex: 1 }}>
          {meta.fileName}
        </Text>
        <Text variant="caption" color="textMuted" style={{ marginLeft: space.s2 }}>
          {formatByteSize(meta.byteSize)}
        </Text>
      </View>
    </View>
  );
}

function PdfAttachmentCard({
  meta,
  onRemove,
  removing,
}: {
  meta: NoteAttachment;
  onRemove?: () => void;
  removing?: boolean;
}) {
  const { colors } = useTheme();
  const { attachments } = useServices();
  const act = useAction();
  const [opening, setOpening] = useState(false);

  async function open() {
    if (opening) return;
    setOpening(true);
    try {
      await act(attachments.openPdf(meta.id));
    } finally {
      setOpening(false);
    }
  }

  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        minHeight: TOUCH,
        borderRadius: radius.md,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.elevated,
        paddingLeft: space.s3,
        paddingRight: onRemove ? space.s1 : space.s3,
        paddingVertical: space.s2,
        gap: space.s2,
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Open PDF ${meta.fileName}`}
        disabled={opening}
        onPress={() => void open()}
        style={{
          flex: 1,
          minHeight: TOUCH,
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.s3,
        }}
      >
        <View
          style={{
            width: 40,
            height: 40,
            borderRadius: radius.sm,
            backgroundColor: colors.accentGlass,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Icon name="file-text" color="primary" />
        </View>
        <View style={{ flex: 1 }}>
          <Text numberOfLines={1}>{meta.fileName}</Text>
          <Text variant="caption" color="textMuted">
            {opening ? 'Opening PDF…' : `PDF · ${formatByteSize(meta.byteSize)}`}
          </Text>
        </View>
        <Icon name="external-link" size={18} color="textMuted" />
      </Pressable>
      {onRemove && (
        <IconButton
          icon="trash-2"
          label={`Remove ${meta.fileName}`}
          disabled={!!removing}
          onPress={onRemove}
        />
      )}
    </View>
  );
}

export function InlineAttachmentBlock({
  meta,
  loaded,
  onRemove,
  removing,
}: {
  attachmentId: Id;
  meta?: NoteAttachment;
  loaded: boolean;
  onRemove?: () => void;
  removing?: boolean;
}) {
  const { colors } = useTheme();
  if (!meta) {
    if (!loaded) {
      return (
        <View
          style={{
            minHeight: TOUCH,
            borderRadius: radius.md,
            borderWidth: 1,
            borderColor: colors.border,
            backgroundColor: colors.surfaceAlt,
            padding: space.s3,
            justifyContent: 'center',
          }}
        >
          <Text variant="caption" color="textMuted">
            Loading attachment…
          </Text>
        </View>
      );
    }
    if (!onRemove) return null;
    return (
      <View
        style={{
          minHeight: TOUCH,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          borderRadius: radius.md,
          borderWidth: 1,
          borderColor: colors.border,
          backgroundColor: colors.surfaceAlt,
          paddingLeft: space.s3,
          paddingRight: space.s1,
        }}
      >
        <Text variant="caption" color="textMuted">
          Unavailable attachment
        </Text>
        <IconButton
          icon="trash-2"
          label="Remove unavailable attachment"
          disabled={!!removing}
          onPress={onRemove}
        />
      </View>
    );
  }
  const extraProps = {
    ...(onRemove ? { onRemove } : {}),
    ...(removing !== undefined ? { removing } : {}),
  };
  if (meta.kind === 'image') {
    return <ImageAttachmentCard meta={meta} {...extraProps} />;
  }
  return <PdfAttachmentCard meta={meta} {...extraProps} />;
}
