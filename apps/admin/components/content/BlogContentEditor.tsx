'use client';
import React, { useEffect, useState } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Image from '@tiptap/extension-image';
import { HtmlPreview } from './RichHtmlEditor';
import { smallButton } from './ui';

type Props = { value: string; onChange: (html: string) => void; rows?: number; placeholder?: string; disabled?: boolean; invalid?: boolean };

export function BlogContentEditor({ value, onChange, rows = 18, placeholder, disabled, invalid }: Props) {
  const [mode, setMode] = useState<'write' | 'html' | 'preview'>('write');
  const editor = useEditor({
    immediatelyRender: false,
    content: value || '<p></p>',
    editable: !disabled,
    extensions: [StarterKit.configure({ heading: { levels: [2, 3] } }), Image.configure({ allowBase64: false })],
    onUpdate: ({ editor: current }) => onChange(current.getHTML()),
  });
  useEffect(() => {
    if (editor && editor.getHTML() !== value) editor.commands.setContent(value || '<p></p>', { emitUpdate: false });
  }, [editor, value]);
  useEffect(() => { editor?.setEditable(!disabled); }, [editor, disabled]);
  const height = Math.max(280, rows * 21);
  const tool = (label: string, run: () => void) => (
    <button key={label} type="button" className="btn btn-secondary" style={{ ...smallButton, minHeight: 34 }}
      disabled={Boolean(disabled) || !editor} onClick={run}>{label}</button>
  );
  const tools: Array<[string, () => void]> = [
    ['Bold', () => editor?.chain().focus().toggleBold().run()],
    ['Italic', () => editor?.chain().focus().toggleItalic().run()],
    ['H2', () => editor?.chain().focus().toggleHeading({ level: 2 }).run()],
    ['H3', () => editor?.chain().focus().toggleHeading({ level: 3 }).run()],
    ['• List', () => editor?.chain().focus().toggleBulletList().run()],
    ['1. List', () => editor?.chain().focus().toggleOrderedList().run()],
    ['Quote', () => editor?.chain().focus().toggleBlockquote().run()],
    ['Link', () => {
      const url = window.prompt('Select text first, then paste an http or https link URL');
      if (url && /^https?:\/\//i.test(url.trim())) {
        editor?.chain().focus().setLink({ href: url.trim(), target: '_blank', rel: 'noopener noreferrer' }).run();
      } else if (url) {
        window.alert('Please enter a link starting with http:// or https://');
      }
    }],
    ['Image', () => {
      const url = window.prompt('Paste an http or https image URL');
      if (url && /^https?:\/\//i.test(url.trim())) editor?.chain().focus().setImage({ src: url.trim(), alt: '' }).run();
    }],
  ];
  return (
    <div>
      <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginBottom: 8 }}>
        {mode === 'write' && tools.map(([label, run]) => tool(label, run))}
        {(['write', 'html', 'preview'] as const).map((tab) => (
          <button key={tab} type="button" className={`btn ${mode === tab ? 'btn-primary' : 'btn-secondary'}`}
            style={{ ...smallButton, minHeight: 34 }} onClick={() => setMode(tab)}>
            {tab === 'write' ? 'Write' : tab === 'html' ? 'HTML' : 'Preview'}
          </button>
        ))}
      </div>
      {mode === 'write' && (
        <div style={{ minHeight: height, padding: 14, border: `1px solid ${invalid ? 'var(--badge-danger-text)' : 'var(--border-color)'}`, borderRadius: 'var(--radius-sm)', background: '#fff' }}>
          <EditorContent editor={editor} />
          {!value && <span style={{ color: '#94a3b8' }}>{placeholder || 'Start writing your blog…'}</span>}
          <style jsx>{`:global(.ProseMirror) { min-height: ${height - 28}px; outline: none; line-height: 1.65; } :global(.ProseMirror a) { color: #4f46e5; text-decoration: underline; cursor: pointer; } :global(.ProseMirror img) { max-width: 100%; height: auto; }`}</style>
        </div>
      )}
      {mode === 'html' && <textarea className="input-control" value={value} onChange={(e) => onChange(e.target.value)}
        disabled={disabled} placeholder={placeholder} style={{ minHeight: height, fontFamily: 'monospace' }} />}
      {mode === 'preview' && <HtmlPreview html={value} height={height} title="Blog preview" />}
      <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Write with the buttons above. HTML is available if needed.</p>
    </div>
  );
}
