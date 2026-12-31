import { useEffect, useRef, useState } from "react";

/** Largura real de um gráfico, para o texto não encolher no celular nem crescer demais no monitor grande. */
export function useWidth() {
  const ref = useRef(null);
  const [width, setWidth] = useState(640);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(entry.contentRect.width, 220)));
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}
