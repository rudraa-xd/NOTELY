import { useMemo } from 'react';
import { View } from 'react-native';
import type { NoteAttachment } from '@/core/contracts';
import { Checkbox, Divider, radius, space, Text, useTheme } from '@/design-system';
import { InlineAttachmentBlock } from './attachment-blocks';
import { parseMarkdown, type Block, type Span } from './markdown';

function Spans({ spans }: { spans: Span[] }) {
  const { colors } = useTheme();
  return spans.map((s, i) => (
    <Text
      key={i}
      strike={!!s.strike}
      style={[
        { fontSize: undefined, lineHeight: undefined, fontWeight: s.bold ? '700' : undefined },
        s.italic && { fontStyle: 'italic' },
        s.code && { fontFamily: 'monospace', backgroundColor: colors.surfaceAlt },
      ]}
    >
      {s.text}
      {s.url ? ` (${s.url})` : ''}
    </Text>
  ));
}

function BlockView({
  block,
  onToggle,
  attachmentMap,
  attachmentsLoaded,
}: {
  block: Block;
  onToggle: (line: number) => void;
  attachmentMap: ReadonlyMap<string, NoteAttachment>;
  attachmentsLoaded: boolean;
}) {
  const { colors } = useTheme();
  switch (block.type) {
    case 'heading':
      return (
        <Text
          selectable
          accessibilityRole="header"
          variant={block.level === 1 ? 'title' : 'heading'}
          style={block.level === 3 && { fontSize: 16 }}
        >
          <Spans spans={block.spans} />
        </Text>
      );
    case 'paragraph':
      return (
        <Text selectable>
          <Spans spans={block.spans} />
        </Text>
      );
    case 'quote':
      return (
        <View style={{ borderLeftWidth: 3, borderColor: colors.border, paddingLeft: space.s3 }}>
          <Text selectable color="textMuted">
            <Spans spans={block.spans} />
          </Text>
        </View>
      );
    case 'item':
      return (
        <View
          style={{
            flexDirection: 'row',
            alignItems: block.checked === undefined ? 'flex-start' : 'center',
            paddingLeft: block.depth * space.s4,
          }}
        >
          {block.checked === undefined ? (
            <Text style={{ minWidth: 24 }}>{block.marker}</Text>
          ) : (
            <Checkbox
              label={block.spans.map((s) => s.text).join('')}
              checked={block.checked}
              onChange={() => onToggle(block.line)}
            />
          )}
          <Text selectable style={{ flex: 1 }} color={block.checked ? 'textMuted' : 'text'}>
            <Spans spans={block.spans} />
          </Text>
        </View>
      );
    case 'code':
      return (
        <View style={{ backgroundColor: colors.surfaceAlt, borderRadius: radius.sm, padding: space.s3 }}>
          <Text selectable variant="bodySmall" style={{ fontFamily: 'monospace' }}>
            {block.text}
          </Text>
        </View>
      );
    case 'rule':
      return <Divider />;
    case 'attachment': {
      const meta = attachmentMap.get(block.attachmentId);
      return (
        <InlineAttachmentBlock
          attachmentId={block.attachmentId}
          {...(meta ? { meta } : {})}
          loaded={attachmentsLoaded}
        />
      );
    }
  }
}

export function MarkdownView({
  source,
  onToggle,
  attachments = [],
  attachmentsLoaded = true,
}: {
  source: string;
  onToggle: (line: number) => void;
  attachments?: readonly NoteAttachment[];
  attachmentsLoaded?: boolean;
}) {
  const blocks = useMemo(() => parseMarkdown(source), [source]);
  const attachmentMap = useMemo(() => new Map(attachments.map((a) => [a.id, a])), [attachments]);
  return (
    <View style={{ gap: space.s2 }}>
      {blocks.map((b, i) => (
        <BlockView
          key={i}
          block={b}
          onToggle={onToggle}
          attachmentMap={attachmentMap}
          attachmentsLoaded={attachmentsLoaded}
        />
      ))}
    </View>
  );
}
