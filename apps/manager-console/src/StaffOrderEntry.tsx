import { MESSAGES } from "@voice-iot-waiter/i18n";
import { unverifiedAllergy } from "./allergenNames";
import { httpsCallable } from "firebase/functions";
import { useEffect, useRef, useState } from "react";
import { getFirebaseFunctions } from "./firebase";

type Timing = "NOW" | "WITH_STARTERS" | "WITH_MAINS";

interface Item {
  id: string;
  name: string;
  available: boolean;
  price: number;
  isDrink?: boolean;
  modifierGroups: Array<{
    id: string;
    name: string;
    minSelections: number;
    maxSelections: number;
    required: boolean;
    options: Array<{ id: string; name: string; available: boolean; priceDelta: number }>;
  }>;
}

interface Context {
  currency: string;
  items: Item[];
  participants: Array<{ id: string; displayName: string; activeFoodCourses: string[]; canStartMains: boolean }>;
}

interface Line {
  lineId: string;
  menuItemId: string;
  name: string;
  quantity: number;
  modifierOptionIds: string[];
  notes: string;
  allergyFlag: boolean;
  guestAllergens: string[];
  allergyText: string;
  isDrink: boolean;
  unitPrice: number;
}

const timingValues: Timing[] = ["NOW", "WITH_STARTERS", "WITH_MAINS"];

export function StaffOrderEntry({ sessionId, locale, onSubmitted }: {
  sessionId: string;
  locale: string;
  onSubmitted: () => Promise<void>;
}) {
  const [context, setContext] = useState<Context | null>(null);
  const [open, setOpen] = useState(false);
  const [reload, setReload] = useState(0);
  const [participantId, setParticipantId] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [itemId, setItemId] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [notes, setNotes] = useState("");
  const [allergyFlag, setAllergyFlag] = useState(false);
  const [guestAllergens, setGuestAllergens] = useState<string[]>([]);
  const [allergyText, setAllergyText] = useState("");
  const [editingLineId, setEditingLineId] = useState<string | null>(null);
  const [options, setOptions] = useState<string[]>([]);
  const [lines, setLines] = useState<Line[]>([]);
  const [timing, setTiming] = useState<Timing>("NOW");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const attempted = useRef<{ snapshot: string; key: string } | null>(null);
  const tr = (he: string, en: string, ru: string) => locale === "he" ? he : locale === "ru" ? ru : en;

  useEffect(() => {
    if (!open) return;
    let active = true;
    httpsCallable<{ sessionId: string }, Context>(getFirebaseFunctions(), "getStaffOrderEntry")({ sessionId }).then(({ data }) => {
      if (active) setContext(data);
    }).catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : "Menu unavailable");
    });
    return () => { active = false; };
  }, [open, reload, sessionId]);

  const allergyCopy = (locale === "he" || locale === "ru" ? MESSAGES[locale] : MESSAGES.en).guest;
  const items = context?.items.filter((item) => item.available) ?? [];
  const item = items.find((entry) => entry.id === itemId);
  const participant = context?.participants.find((entry) => entry.id === participantId);
  const validOptions = item?.modifierGroups.every((group) => {
    const count = group.options.filter((option) => options.includes(option.id)).length;
    return count >= Math.max(group.required ? 1 : 0, group.minSelections) && count <= group.maxSelections;
  });
  const timingOptions = lines.some((line) => line.isDrink) ? timingValues.filter((value) =>
    value === "NOW" || lines.some((line) => !line.isDrink)
    || participant?.activeFoodCourses.includes(value === "WITH_STARTERS" ? "starter" : "main")
  ) : [];
  const money = (amount: number) => new Intl.NumberFormat(locale, { style: "currency", currency: context?.currency ?? "ILS" }).format(amount);

  function addLine() {
    if (!item || !validOptions || !Number.isInteger(quantity) || quantity < 1 || quantity > 20 || (!editingLineId && lines.length >= 20)) return;
    const optionPrice = item.modifierGroups.flatMap((group) => group.options)
      .filter((option) => options.includes(option.id)).reduce((total, option) => total + option.priceDelta, 0);
    const line: Line = {
      lineId: editingLineId ?? crypto.randomUUID(), menuItemId: item.id, name: item.name, quantity, notes, allergyFlag,
      guestAllergens, allergyText: allergyText.trim(),
      modifierOptionIds: options, isDrink: item.isDrink === true, unitPrice: item.price + optionPrice,
    };
    setLines(editingLineId ? lines.map((entry) => entry.lineId === editingLineId ? line : entry) : [...lines, line]);
    setEditingLineId(null);
    setItemId("");
    setOptions([]);
    setQuantity(1);
    setNotes("");
    setAllergyFlag(false);
    setGuestAllergens([]);
    setAllergyText("");
    setSuccess(false);
  }

  function editLine(line: Line) {
    setEditingLineId(line.lineId);
    setItemId(line.menuItemId);
    setQuantity(line.quantity);
    setNotes(line.notes);
    setOptions(line.modifierOptionIds);
    setAllergyFlag(line.allergyFlag);
    setGuestAllergens(line.guestAllergens);
    setAllergyText(line.allergyText);
  }

  async function submit() {
    if (busy || editingLineId || !lines.length || (!participant && !displayName.trim())) return;
    const payload = {
      sessionId, participantId, displayName: displayName.trim(),
      drinkTiming: timingOptions.includes(timing) ? timing : "NOW",
      lines: lines.map(({ name, isDrink, unitPrice, ...line }) => line),
    };
    const snapshot = JSON.stringify(payload);
    if (attempted.current?.snapshot !== snapshot) attempted.current = { snapshot, key: crypto.randomUUID() };
    setBusy(true);
    setError("");
    setSuccess(false);
    try {
      const { data } = await httpsCallable<typeof payload & { idempotencyKey: string }, { participantId: string }>(
        getFirebaseFunctions(), "submitStaffOrder",
      )({ ...payload, idempotencyKey: attempted.current.key });
      setParticipantId(data.participantId);
      attempted.current = null;
      setLines([]);
      setTiming("NOW");
      setSuccess(true);
      setReload((value) => value + 1);
      await onSubmitted();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Order unavailable");
      setReload((value) => value + 1);
    } finally {
      setBusy(false);
    }
  }

  async function startMains() {
    setBusy(true);
    setError("");
    try {
      await httpsCallable(getFirebaseFunctions(), "startStaffMains")({ sessionId, participantId });
      setReload((value) => value + 1);
      await onSubmitted();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not release mains");
    } finally {
      setBusy(false);
    }
  }

  const title = tr("הזמנה לאורח ללא טלפון", "Order for a diner without a phone", "Заказ для гостя без телефона");
  return (
    <section className="floor-section">
      <button className="secondary-action" type="button" aria-expanded={open} disabled={busy} onClick={() => setOpen(!open)}>{title}</button>
      {open ? <div className="staff-order-entry">
        {error ? <p role="alert">{error}</p> : null}
        {success ? <p role="status">{tr("ההזמנה התקבלה", "Order accepted", "Заказ принят")}</p> : null}
        {!context && !error ? <p role="status">{tr("טוען תפריט", "Loading menu", "Загрузка меню")}</p> : null}
        {!context && error ? <button type="button" className="secondary-action" onClick={() => { setError(""); setReload(reload + 1); }}>{tr("נסה שוב", "Retry", "Повторить")}</button> : null}
        {context ? <>
          <label>{tr("אורח", "Diner", "Гость")}
            <select value={participantId} disabled={busy} onChange={(event) => { setParticipantId(event.target.value); setTiming("NOW"); }}>
              <option value="">{tr("אורח חדש", "New diner", "Новый гость")}</option>
              {context.participants.map((entry) => <option key={entry.id} value={entry.id}>{entry.displayName}</option>)}
            </select>
          </label>
          {participant?.canStartMains ? <button type="button" className="secondary-action" disabled={busy} onClick={() => void startMains()}>
            {tr("שלח מנות עיקריות", "Send mains", "Отправить основные блюда")}
          </button> : null}
          {!participantId ? <label>{tr("שם האורח", "Diner name", "Имя гостя")}
            <input value={displayName} disabled={busy} maxLength={60} onChange={(event) => setDisplayName(event.target.value)} />
          </label> : null}
          <label>{tr("מנה", "Menu item", "Блюдо")}
            <select value={itemId} disabled={busy} onChange={(event) => { setItemId(event.target.value); setQuantity(1); setOptions([]); }}>
              <option value="">{tr("בחר מנה", "Choose an item", "Выберите блюдо")}</option>
              {items.map((entry) => <option key={entry.id} value={entry.id}>{entry.name} ({money(entry.price)})</option>)}
            </select>
          </label>
          {item ? <>
            <label>{tr("כמות", "Quantity", "Количество")}
              <input type="number" min={1} max={20} value={quantity} disabled={busy} onChange={(event) => setQuantity(event.target.valueAsNumber || 0)} />
            </label>
            {item.modifierGroups.map((group) => <fieldset key={group.id} disabled={busy}>
              <legend>{group.name} ({Math.max(group.required ? 1 : 0, group.minSelections)} to {group.maxSelections})</legend>
              {group.options.filter((option) => option.available).map((option) => <label key={option.id}>
                <input type="checkbox" checked={options.includes(option.id)} onChange={(event) => {
                  const checked = event.target.checked;
                  setOptions((current) => checked
                    ? [...current.filter((id) => group.maxSelections !== 1 || !group.options.some((member) => member.id === id)), option.id]
                    : current.filter((id) => id !== option.id));
                }} /> {option.name}{option.priceDelta ? ` (${money(option.priceDelta)})` : ""}
              </label>)}
            </fieldset>)}
            <label>{tr("הערות למנה", "Dish notes", "Примечания к блюду")}
              <input maxLength={500} value={notes} disabled={busy} onChange={(event) => setNotes(event.target.value)} />
            </label>
            <label><input type="checkbox" checked={allergyFlag} disabled={busy} onChange={(event) => {
              setAllergyFlag(event.target.checked);
              if (!event.target.checked) { setGuestAllergens([]); setAllergyText(""); }
            }} />
              {tr("דורש בדיקת אלרגיה", "Requires allergy review", "Требуется проверка аллергии")}
            </label>
            {allergyFlag ? <fieldset disabled={busy}>
              <legend>{allergyCopy.allergyAllergens}</legend>
              {Object.entries(allergyCopy.allergenLabels).map(([id, name]) => <label key={id}>
                <input type="checkbox" checked={guestAllergens.includes(id)} onChange={(event) => {
                  const checked = event.target.checked;
                  setGuestAllergens((current) => checked ? [...current, id] : current.filter((value) => value !== id));
                }} /> {name}
              </label>)}
              <label>{allergyCopy.allergyTextLabel}
                <input value={allergyText} maxLength={160} onChange={(event) => setAllergyText(event.target.value)} />
              </label>
              <small>{allergyCopy.allergyTextHint}</small>
            </fieldset> : null}
            <button type="button" className="secondary-action" disabled={busy || !validOptions || quantity < 1 || quantity > 20 || !Number.isInteger(quantity) || (!editingLineId && lines.length >= 20)} onClick={addLine}>
              {editingLineId ? tr("שמור מנה", "Save item", "Сохранить блюдо") : tr("הוסף להזמנה", "Add to order", "Добавить к заказу")}
            </button>
          </> : null}
          {lines.length ? <>
            <ul className="floor-lines">
              {lines.map((line) => <li key={line.lineId}>
                <span>{line.quantity} × {line.name}{line.allergyText ? ` (${unverifiedAllergy(locale, line.allergyText)})` : ""}</span>
                <span>{money(line.quantity * line.unitPrice)}</span>
                <button className="secondary-action" type="button" disabled={busy || Boolean(editingLineId)} onClick={() => editLine(line)}>{tr("ערוך", "Edit", "Изменить")}</button>
                <button aria-label={`${tr("הסר", "Remove", "Удалить")} ${line.name}`} className="secondary-action" type="button" disabled={busy}
                  onClick={() => {
                    setLines(lines.filter((entry) => entry.lineId !== line.lineId));
                    if (editingLineId === line.lineId) { setEditingLineId(null); setItemId(""); }
                  }}>{tr("הסר", "Remove", "Удалить")}</button>
              </li>)}
            </ul>
            {timingOptions.length > 1 ? <label>{tr("תזמון משקאות", "Drink timing", "Когда подать напитки")}
              <select value={timingOptions.includes(timing) ? timing : "NOW"} disabled={busy} onChange={(event) => setTiming(event.target.value as Timing)}>
                {timingOptions.map((value) => <option key={value} value={value}>
                  {value === "NOW" ? tr("עכשיו", "Now", "Сейчас") : value === "WITH_STARTERS"
                    ? tr("עם הראשונות", "With starters", "С закусками") : tr("עם העיקריות", "With mains", "С основными")}
                </option>)}
              </select>
            </label> : null}
            <button type="button" className="secondary-action" disabled={busy || Boolean(editingLineId) || (!participant && !displayName.trim())} onClick={() => void submit()}>
              {tr("אישור ושליחה", "Confirm and send", "Подтвердить и отправить")}
            </button>
          </> : null}
        </> : null}
      </div> : null}
    </section>
  );
}
