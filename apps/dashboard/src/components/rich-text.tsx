'use client';
import Image from '@tiptap/extension-image';
import Link from '@tiptap/extension-link';
import TextAlign from '@tiptap/extension-text-align';
import Underline from '@tiptap/extension-underline';
import { EditorContent, useEditor, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import {
  AlignCenter, AlignLeft, AlignRight, Bold, Heading2, Heading3, ImagePlus, Italic, Link2, List, ListOrdered, Quote, Redo2, Underline as U, Undo2, Unlink,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button, Dialog, DialogContent, DialogHeader, DialogTitle, cn } from '@edusphere/ui';
import { MediaLibrary } from './media';

function Tool({ on, active, label, children }: { on: () => void; active?: boolean; label: string; children: React.ReactNode }) {
  return <button type="button" onClick={on} title={label} aria-label={label} className={cn('rounded p-1.5 hover:bg-secondary', active && 'bg-secondary text-primary')}>{children}</button>;
}

function Toolbar({ editor, onImage }: { editor: Editor; onImage: () => void }) {
  const link = () => {
    const prev = editor.getAttributes('link').href as string | undefined;
    const url = window.prompt('Link URL (https://… or /page)', prev ?? 'https://');
    if (url === null) return;
    if (!url) return editor.chain().focus().unsetLink().run();
    if (!/^(https?:\/\/|\/|mailto:|tel:)/.test(url)) return;
    editor.chain().focus().extendMarkRange('link').setLink({ href: url }).run();
  };
  return (
    <div className="flex flex-wrap gap-0.5 border-b bg-muted/40 p-1">
      <Tool label="Bold" on={() => editor.chain().focus().toggleBold().run()} active={editor.isActive('bold')}><Bold className="h-4 w-4" /></Tool>
      <Tool label="Italic" on={() => editor.chain().focus().toggleItalic().run()} active={editor.isActive('italic')}><Italic className="h-4 w-4" /></Tool>
      <Tool label="Underline" on={() => editor.chain().focus().toggleUnderline().run()} active={editor.isActive('underline')}><U className="h-4 w-4" /></Tool>
      <Tool label="Heading" on={() => editor.chain().focus().toggleHeading({ level: 2 }).run()} active={editor.isActive('heading', { level: 2 })}><Heading2 className="h-4 w-4" /></Tool>
      <Tool label="Sub-heading" on={() => editor.chain().focus().toggleHeading({ level: 3 }).run()} active={editor.isActive('heading', { level: 3 })}><Heading3 className="h-4 w-4" /></Tool>
      <Tool label="Bullet list" on={() => editor.chain().focus().toggleBulletList().run()} active={editor.isActive('bulletList')}><List className="h-4 w-4" /></Tool>
      <Tool label="Numbered list" on={() => editor.chain().focus().toggleOrderedList().run()} active={editor.isActive('orderedList')}><ListOrdered className="h-4 w-4" /></Tool>
      <Tool label="Quote" on={() => editor.chain().focus().toggleBlockquote().run()} active={editor.isActive('blockquote')}><Quote className="h-4 w-4" /></Tool>
      <Tool label="Align left" on={() => editor.chain().focus().setTextAlign('left').run()} active={editor.isActive({ textAlign: 'left' })}><AlignLeft className="h-4 w-4" /></Tool>
      <Tool label="Align centre" on={() => editor.chain().focus().setTextAlign('center').run()} active={editor.isActive({ textAlign: 'center' })}><AlignCenter className="h-4 w-4" /></Tool>
      <Tool label="Align right" on={() => editor.chain().focus().setTextAlign('right').run()} active={editor.isActive({ textAlign: 'right' })}><AlignRight className="h-4 w-4" /></Tool>
      <Tool label="Link" on={link} active={editor.isActive('link')}><Link2 className="h-4 w-4" /></Tool>
      <Tool label="Remove link" on={() => editor.chain().focus().unsetLink().run()}><Unlink className="h-4 w-4" /></Tool>
      <Tool label="Insert image" on={onImage}><ImagePlus className="h-4 w-4" /></Tool>
      <Tool label="Undo" on={() => editor.chain().focus().undo().run()}><Undo2 className="h-4 w-4" /></Tool>
      <Tool label="Redo" on={() => editor.chain().focus().redo().run()}><Redo2 className="h-4 w-4" /></Tool>
    </div>
  );
}

/** Rich text editor. Output is HTML; the API sanitises it again before storing. */
export function RichText({ value, onChange, dir, minHeight = 180 }: { value: string; onChange: (html: string) => void; dir?: 'rtl' | 'ltr'; minHeight?: number }) {
  const [picking, setPicking] = useState(false);
  const editor = useEditor({
    extensions: [StarterKit, Underline, Link.configure({ openOnClick: false, autolink: true }), Image, TextAlign.configure({ types: ['heading', 'paragraph'] })],
    content: value || '',
    immediatelyRender: false,
    editorProps: { attributes: { class: 'prose-content max-w-none p-3 focus:outline-none', dir: dir ?? 'auto', style: `min-height:${minHeight}px` } },
    onUpdate: ({ editor: e }) => onChange(e.isEmpty ? '' : e.getHTML()),
  });
  useEffect(() => {
    if (editor && value !== editor.getHTML() && !(editor.isEmpty && !value)) editor.commands.setContent(value || '', false);
  }, [value, editor]);
  if (!editor) return <div className="h-40 animate-pulse rounded-md border bg-muted/40" />;
  return (
    <div className="overflow-hidden rounded-md border bg-background focus-within:ring-2 focus-within:ring-ring">
      <Toolbar editor={editor} onImage={() => setPicking(true)} />
      <EditorContent editor={editor} />
      <Dialog open={picking} onOpenChange={setPicking}>
        <DialogContent wide>
          <DialogHeader><DialogTitle>Insert image</DialogTitle></DialogHeader>
          <MediaLibrary selectable onSelect={(m) => { editor.chain().focus().setImage({ src: m.url, alt: m.alt ?? '' }).run(); setPicking(false); }} />
          <Button variant="ghost" onClick={() => setPicking(false)}>Close</Button>
        </DialogContent>
      </Dialog>
    </div>
  );
}
