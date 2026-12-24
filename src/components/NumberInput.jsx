import { useEffect, useLayoutEffect, useRef } from "react";
import { fromDisplay, toDisplay } from "../lib/numberText";

const countAfter = (text, position) => text.slice(position).replace(/[^\d,]/g, "").length;

/** Campo numérico que separa os milhares enquanto a pessoa digita. `onChange` recebe o texto simples. */
function NumberInput({ value, onChange, decimals = 2, allowNegative = false, min, prefix, suffix, ...props }) {
  const input = useRef(null);
  const caret = useRef(null);

  // Os pontos entram e saem do texto, então o cursor é recolocado contando os dígitos à direita.
  useLayoutEffect(() => {
    if (caret.current === null) return;
    const text = input.current.value;
    let position = text.length;
    while (position > 0 && countAfter(text, position) < caret.current) position -= 1;
    caret.current = null;
    input.current.setSelectionRange(position, position);
  });

  useEffect(() => {
    const isBelow = min !== undefined && value !== "" && !(Number(value) >= min);
    input.current.setCustomValidity(isBelow ? (min > 0 ? "Informe um valor maior que zero." : "O valor não pode ser negativo.") : "");
  }, [min, value]);

  const field = (
    <input
      autoComplete="off"
      placeholder={decimals === 0 ? "0" : "0,00"}
      {...props}
      inputMode={decimals === 0 ? "numeric" : "decimal"}
      onChange={(event) => {
        const { value: text, selectionStart } = event.target;
        caret.current = countAfter(text, selectionStart ?? text.length);
        onChange(fromDisplay(text, { decimals, allowNegative, isPasted: event.nativeEvent.inputType === "insertFromPaste" }));
      }}
      ref={input}
      type="text"
      value={toDisplay(value)}
    />
  );
  if (!prefix && !suffix) return field;
  return <span className="number-field">{prefix && <span aria-hidden="true">{prefix}</span>}{field}{suffix && <span aria-hidden="true">{suffix}</span>}</span>;
}

export default NumberInput;
