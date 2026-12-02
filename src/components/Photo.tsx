import {useState} from 'react';
import {ImageOff} from 'lucide-react';

/** Lazily loaded photo that falls back to a placeholder while the upload from another device is pending. */
export function Photo({src, alt = '', className = ''}: {src?: string; alt?: string; className?: string}) {
  const [failed, setFailed] = useState<string | null>(null);
  if (!src || failed === src) {
    return <span className={`photo-missing ${className}`} aria-label={alt}><ImageOff size={20} /></span>;
  }
  return <img className={className} src={src} alt={alt} loading="lazy" decoding="async" draggable={false} onError={() => setFailed(src)} />;
}
