import React, { useEffect, useRef } from 'react';
import suneditor from 'suneditor';
import 'suneditor/css/editor';
import 'suneditor/css/contents';
import {
  fontSize,
  blockStyle,
  list,
  align
} from 'suneditor/plugins';

/**
 * React 19 wrapper around suneditor v3 providing a Word-like rich text editor.
 */
const SunEditorField = ({
  value = '',
  onChange,
  placeholder = '',
  minHeight = '320px',
  disabled = false
}) => {
  const textareaRef = useRef(null);
  const editorRef = useRef(null);
  const onChangeRef = useRef(onChange);
  const isInternalChangeRef = useRef(false);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    if (!textareaRef.current) return undefined;

    const instance = suneditor.create(textareaRef.current, {
      plugins: {
        fontSize,
        blockStyle,
        list,
        align
      },
      buttonList: [
        ['undo', 'redo'],
        ['blockStyle', 'fontSize'],
        ['bold', 'underline', 'italic', 'strike'],
        ['list', 'align'],
        ['removeFormat']
      ],
      width: '100%',
      height: 'auto',
      minHeight,
      placeholder,
      defaultStyle: 'font-family: inherit; font-size: 14px; line-height: 1.6;',
      value: value || ''
    });

    editorRef.current = instance;

    const emitChange = () => {
      if (!editorRef.current) return;
      isInternalChangeRef.current = true;
      const html = editorRef.current.$.html.get() || '';
      const wysiwyg = editorRef.current.$.frameContext?.get('wysiwyg');
      const plainText = wysiwyg ? (wysiwyg.innerText || wysiwyg.textContent || '') : '';
      if (onChangeRef.current) {
        onChangeRef.current(html, plainText);
      }
      setTimeout(() => {
        isInternalChangeRef.current = false;
      }, 0);
    };

    instance.events.onInput = emitChange;
    instance.events.onChange = emitChange;

    if (disabled) {
      instance.readOnly(true);
    }

    return () => {
      try {
        instance.destroy();
      } catch {
        // ignore cleanup errors
      }
      editorRef.current = null;
    };
    // Intentionally initialize once per mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const instance = editorRef.current;
    if (!instance || isInternalChangeRef.current) return;
    const currentHtml = instance.$.html.get() || '';
    if (value !== currentHtml) {
      instance.$.html.set(value || '');
    }
  }, [value]);

  useEffect(() => {
    const instance = editorRef.current;
    if (!instance) return;
    if (typeof instance.readOnly === 'function') {
      instance.readOnly(Boolean(disabled));
    }
  }, [disabled]);

  return (
    <div className="suneditor-app-wrapper w-full min-w-0 max-w-full rounded-xl overflow-hidden border border-primary/25">
      <textarea ref={textareaRef} defaultValue={value} className="hidden" />
    </div>
  );
};

export default SunEditorField;
