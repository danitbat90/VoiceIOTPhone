import { MESSAGES } from "@voice-iot-waiter/i18n";
import { allergenList, unverifiedAllergy } from "./allergenNames";
import { httpsCallable } from "firebase/functions";
import { useEffect, useRef, useState } from "react";
import { getFirebaseFunctions } from "./firebase";

type Timing = "NOW" | "WITH_STARTERS" | "WITH_MAINS";

interface Item {
  id: string;
  name: string;
  available: boolean;
  price: number;
  stockStatus?: "AVAILABLE" | "LIMITED" | "OUT_OF_STOCK" | "HIDDEN";
  stockLeft?: number;
  isDrink?: boolean;
  course?: "starter" | "main";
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
  orderingAvailable?: boolean;
  items: Item[];
  participants: Array<{ id: string; displayName: string; activeFoodCourses: string[] }>;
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
  drinkTiming?: Timing;
  optionNames: string[];
}

const timingValues: Timing[] = ["NOW", "WITH_STARTERS", "WITH_MAINS"];

interface Props {
  sessionId: string;
  locale: string;
  onSubmitted: () => Promise<void>;
}

export function StaffOrderEntry(props: Props) {
  return <SessionOrder key={props.sessionId} {...props} />;
}

function SessionOrder({ sessionId, locale, onSubmitted }: Props) {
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
  const [checkedQuantity, setCheckedQuantity] = useState(false);
  const [refreshing, setRefreshing] = useState(true);
  const [stale, setStale] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const [unresolvedAttempt, setUnresolvedAttempt] = useState(false);
  const attempted = useRef<{ snapshot: string; key: string } | null>(null);
  const carts = useRef(new Map<string, { lines: Line[]; attempt: typeof attempted.current }>());
  const tr = (he: string, en: string, ru: string, ar: string) => locale === "he" ? he : locale === "ru" ? ru : locale === "ar" ? ar : en;

  useEffect(() => {
    if (!open) return;
    let active = true;
    let pending = false;
    const refresh = (showLoading: boolean) => {
      if (pending) return;
      pending = true;
      if (showLoading) setRefreshing(true);
      httpsCallable<{ sessionId: string }, Context>(getFirebaseFunctions(), "getStaffOrderEntry")({ sessionId }).then(({ data }) => {
        if (!active) return;
        setContext(data);
        setStale(false);
      }).catch((cause: unknown) => {
        if (!active) return;
        setStale(true);
        setError(cause instanceof Error ? cause.message : "Menu unavailable");
      }).finally(() => { pending = false; if (active) setRefreshing(false); });
    };
    refresh(true);
    const timer = window.setInterval(() => refresh(false), 10_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [open, reload, sessionId]);

  const allergyCopy = (locale === "he" || locale === "ru" || locale === "ar" ? MESSAGES[locale] : MESSAGES.en).guest;
  const menuItems = context?.items.filter((item) => item.stockStatus !== "HIDDEN") ?? [];
  const items = menuItems.filter((item) => item.available && item.stockStatus !== "OUT_OF_STOCK");
  const item = items.find((entry) => entry.id === itemId);
  const participant = context?.participants.find((entry) => entry.id === participantId);
  const validDiner = participantId ? Boolean(participant) : Boolean(displayName.trim());
  const validSelection = (entry: Item, selected: string[]) => selected.every((id) =>
    entry.modifierGroups.some((group) => group.options.some((option) => option.id === id && option.available)))
    && entry.modifierGroups.every((group) => {
      const count = group.options.filter((option) => option.available && selected.includes(option.id)).length;
      return count >= Math.max(group.required ? 1 : 0, group.minSelections) && count <= group.maxSelections;
    });
  const validOptions = item && validSelection(item, options);
  const cartCourses = lines.flatMap((line) => {
    const entry = line.isDrink ? undefined : menuItems.find((candidate) => candidate.id === line.menuItemId);
    return entry?.course && entry.isDrink !== true ? [entry.course as string] : [];
  });
  const timingOptions = lines.some((line) => line.isDrink) ? timingValues.filter((value) => {
    if (value === "NOW") return true;
    const course = value === "WITH_STARTERS" ? "starter" : "main";
    return cartCourses.includes(course) || Boolean(participant?.activeFoodCourses.includes(course));
  }) : [];
  const totals = new Map<string, { name: string; quantity: number }>();
  for (const line of lines) {
    totals.set(line.menuItemId, { name: line.name, quantity: (totals.get(line.menuItemId)?.quantity ?? 0) + line.quantity });
  }
  const large = [...totals.values()].filter((row) => row.quantity > 3);
  const timingNeeded = lines.some((line) => line.isDrink && (line.drinkTiming
    ? !timingOptions.includes(line.drinkTiming) : timingOptions.length > 1));
  const currentPrice = (entry: Item, selected: string[]) => entry.price + entry.modifierGroups.flatMap((group) => group.options)
    .filter((option) => selected.includes(option.id)).reduce((total, option) => total + option.priceDelta, 0);
  const unavailable = lines.some((line) => {
    const current = items.find((entry) => entry.id === line.menuItemId);
    return !current || !validSelection(current, line.modifierOptionIds)
      || (current.stockStatus === "LIMITED" && (totals.get(line.menuItemId)?.quantity ?? 0) > (current.stockLeft ?? 0));
  });
  const priceChanged = lines.some((line) => {
    const current = items.find((entry) => entry.id === line.menuItemId);
    return current && Math.round(currentPrice(current, line.modifierOptionIds) * 100) !== Math.round(line.unitPrice * 100);
  });
  const editorStockApplies = item?.stockStatus === "LIMITED";
  const editorStockLeft = editorStockApplies && item
    ? Math.max(0, (item.stockLeft ?? 0) - (totals.get(item.id)?.quantity ?? 0)
      + (lines.find((line) => line.lineId === editingLineId && line.menuItemId === item.id)?.quantity ?? 0))
    : 20;
  const blockSend = busy || (!unresolvedAttempt && (refreshing || stale || context?.orderingAvailable === false || unavailable || priceChanged || !validDiner || Boolean(itemId || editingLineId)
    || !lines.length || timingNeeded || (large.length > 0 && !checkedQuantity)));
  const money = (amount: number) => new Intl.NumberFormat(locale, { style: "currency", currency: context?.currency ?? "ILS" }).format(amount);

  function addLine() {
    if (!item || !validOptions || stale || context?.orderingAvailable === false || !Number.isInteger(quantity) || quantity < 1 || quantity > Math.min(20, editorStockLeft) || (!editingLineId && lines.length >= 20)) return;
    const chosen = item.modifierGroups.flatMap((group) => group.options).filter((option) => options.includes(option.id));
    const optionPrice = chosen.reduce((total, option) => total + option.priceDelta, 0);
    const line: Line = {
      lineId: editingLineId ?? crypto.randomUUID(), menuItemId: item.id, name: item.name, quantity, notes, allergyFlag,
      guestAllergens, allergyText: allergyText.trim(),
      modifierOptionIds: options, isDrink: item.isDrink === true, unitPrice: item.price + optionPrice,
      optionNames: chosen.map((option) => option.name),
      drinkTiming: lines.find((entry) => entry.lineId === editingLineId && entry.menuItemId === item.id)?.drinkTiming,
    };
    setLines(editingLineId ? lines.map((entry) => entry.lineId === editingLineId ? line : entry) : [...lines, line]);
    setCheckedQuantity(false);
    clearEditor();
  }

  function clearEditor() {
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

  function switchDiner(id: string) {
    carts.current.set(participantId, { lines, attempt: attempted.current });
    const saved = carts.current.get(id);
    setLines(saved?.lines ?? []);
    attempted.current = saved?.attempt ?? null;
    setParticipantId(id);
    setCheckedQuantity(false);
    setError("");
    clearEditor();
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
    if (blockSend) return;
    if (!unresolvedAttempt && lines.some((line) => line.isDrink && timingOptions.length > 1 && !line.drinkTiming)) return;
    const payload = {
      sessionId, participantId, displayName: participantId ? "" : displayName.trim(),
      ...(large.length ? { quantityConfirmed: checkedQuantity } : {}),
      lines: lines.map((line) => ({
        lineId: line.lineId, menuItemId: line.menuItemId, quantity: line.quantity,
        modifierOptionIds: line.modifierOptionIds, notes: line.notes, allergyFlag: line.allergyFlag,
        guestAllergens: line.guestAllergens, allergyText: line.allergyText,
        expectedUnitPriceMinor: Math.round(line.unitPrice * 100),
        ...(line.isDrink ? { drinkTiming: line.drinkTiming ?? "NOW" } : {}),
      })),
    };
    const snapshot = JSON.stringify(payload);
    if (unresolvedAttempt && attempted.current?.snapshot !== snapshot) return;
    if (attempted.current?.snapshot !== snapshot) attempted.current = { snapshot, key: crypto.randomUUID() };
    setBusy(true);
    setError("");
    setSuccess(false);
    try {
      const { data } = await httpsCallable<typeof payload & { idempotencyKey: string }, { participantId: string }>(
        getFirebaseFunctions(), "submitStaffOrder",
      )({ ...payload, idempotencyKey: attempted.current.key });
      setParticipantId(data.participantId);
      carts.current.delete(participantId);
      if (!participantId) setDisplayName("");
      attempted.current = null;
      setUnresolvedAttempt(false);
      setLines([]);
      setCheckedQuantity(false);
      setSuccess(true);
      setReload((value) => value + 1);
      // Submission is already confirmed; a failed floor refresh is not a
      // failed order and must not put its request back into retry state.
      await onSubmitted().catch((cause: unknown) => {
        setError(cause instanceof Error ? cause.message : "Order accepted; floor refresh unavailable.");
      });
    } catch (cause) {
      const code = typeof cause === "object" && cause !== null && "code" in cause ? String(cause.code).replace(/^functions\//, "") : "";
      const definitive = ["invalid-argument", "failed-precondition", "permission-denied", "unauthenticated", "not-found", "already-exists", "resource-exhausted"].includes(code);
      // After a lost response, retry the same request before allowing edits. A
      // successful first attempt may already have consumed the remaining stock.
      setUnresolvedAttempt(!definitive);
      const message = cause instanceof Error ? cause.message : "Order unavailable";
      setError(message.includes("That course is unavailable. Review drink timing.")
        ? tr("המנה שנבחרה לתזמון המשקה כבר לא זמינה. בחרו תזמון אחר.", "The course chosen for this drink is no longer available. Choose another timing.",
          "Выбранный для напитка курс больше недоступен. Выберите другое время.", "الطبق المختار لتوقيت المشروب لم يعد متاحاً. اختر توقيتاً آخر.")
        : message);
      setReload((value) => value + 1);
    } finally {
      setBusy(false);
    }
  }

  const title = tr("הזמנה לאורח ללא טלפון", "Order for a diner without a phone", "Заказ для гостя без телефона", "طلب لضيف بلا هاتف");
  return (
    <section className="floor-section">
      <button className="secondary-action" type="button" aria-expanded={open} disabled={busy} onClick={() => setOpen(!open)}>{title}</button>
      {open ? <div className="staff-order-entry">
        {error ? <p role="alert">{error}</p> : null}
        {success ? <p role="status">{tr("ההזמנה התקבלה", "Order accepted", "Заказ принят", "تم قبول الطلب")}</p> : null}
        {!context && !error ? <p role="status">{tr("טוען תפריט", "Loading menu", "Загрузка меню", "جارٍ تحميل القائمة")}</p> : null}
        {stale ? <button type="button" className="secondary-action" disabled={refreshing} onClick={() => { setError(""); setReload(reload + 1); }}>{tr("נסה שוב", "Retry", "Повторить", "إعادة المحاولة")}</button> : null}
        {context ? <>
          <label>{tr("אורח", "Diner", "Гость", "الضيف")}
            <select value={participantId} disabled={busy || unresolvedAttempt || refreshing} onChange={(event) => switchDiner(event.target.value)}>
              <option value="">{tr("אורח חדש", "New diner", "Новый гость", "ضيف جديد")}</option>
              {participantId && !participant ? <option value={participantId} disabled>{tr("אורח לא זמין", "Diner unavailable", "Гость недоступен", "الضيف غير متاح")}</option> : null}
              {context.participants.map((entry) => <option key={entry.id} value={entry.id}>{entry.displayName}</option>)}
            </select>
          </label>
          {!participantId ? <label>{tr("שם האורח", "Diner name", "Имя гостя", "اسم الضيف")}
            <input value={displayName} disabled={busy || unresolvedAttempt || lines.length > 0} maxLength={60} onChange={(event) => setDisplayName(event.target.value)} />
          </label> : null}
          <label>{tr("מנה", "Menu item", "Блюдо", "الطبق")}
            <select value={itemId} disabled={busy || unresolvedAttempt || !validDiner || stale || refreshing || context.orderingAvailable === false} onChange={(event) => {
              const id = event.target.value;
              clearEditor();
              if (id) setEditingLineId(editingLineId);
              setItemId(id);
            }}>
              <option value="">{tr("בחר מנה", "Choose an item", "Выберите блюдо", "اختر طبقاً")}</option>
              {menuItems.map((entry) => <option key={entry.id} value={entry.id} disabled={!entry.available || entry.stockStatus === "OUT_OF_STOCK"}>
                {entry.name} ({money(entry.price)}){entry.stockStatus === "LIMITED" ? ` · ${tr("נותרו", "Remaining", "Осталось", "المتبقي")}: ${entry.stockLeft ?? 0}`
                  : !entry.available || entry.stockStatus === "OUT_OF_STOCK" ? ` · ${tr("אזל מהמלאי", "Out of stock", "Нет в наличии", "نفد المخزون")}` : ""}
              </option>)}
            </select>
          </label>
          {!item && itemId ? <button type="button" className="secondary-action" disabled={busy || unresolvedAttempt} onClick={clearEditor}>{tr("ביטול", "Cancel", "Отмена", "إلغاء")}</button> : null}
          {item ? <>
            <label>{tr("כמות", "Quantity", "Количество", "الكمية")}
              <input type="number" min={1} max={Math.min(20, editorStockLeft)} value={quantity} disabled={busy} onChange={(event) => setQuantity(event.target.valueAsNumber || 0)} />
            </label>
            {editorStockApplies ? <small>{tr("נותרו להזמנה", "Remaining for this order", "Осталось для заказа", "المتبقي لهذا الطلب")}: {editorStockLeft}</small> : null}
            {item.modifierGroups.map((group) => <fieldset key={group.id} disabled={busy}>
              <legend>{group.name} ({Math.max(group.required ? 1 : 0, group.minSelections)}–{group.maxSelections})</legend>
              {group.options.filter((option) => option.available).map((option) => <label key={option.id}>
                <input type="checkbox" checked={options.includes(option.id)} onChange={(event) => {
                  const checked = event.target.checked;
                  setOptions((current) => checked
                    ? [...current.filter((id) => group.maxSelections !== 1 || !group.options.some((member) => member.id === id)), option.id]
                    : current.filter((id) => id !== option.id));
                }} /> {option.name}{option.priceDelta ? ` (${money(option.priceDelta)})` : ""}
              </label>)}
            </fieldset>)}
            <label>{tr("הערות למנה", "Dish notes", "Примечания к блюду", "ملاحظات الطبق")}
              <input maxLength={500} value={notes} disabled={busy} onChange={(event) => setNotes(event.target.value)} />
            </label>
            <label><input type="checkbox" checked={allergyFlag} disabled={busy} onChange={(event) => {
              setAllergyFlag(event.target.checked);
              if (!event.target.checked) { setGuestAllergens([]); setAllergyText(""); }
            }} />
              {tr("דורש בדיקת אלרגיה", "Requires allergy review", "Требуется проверка аллергии", "يتطلب مراجعة الحساسية")}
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
            <button type="button" className="secondary-action" disabled={busy || stale || context.orderingAvailable === false || !validDiner || !validOptions || quantity < 1 || quantity > Math.min(20, editorStockLeft) || !Number.isInteger(quantity) || (!editingLineId && lines.length >= 20)} onClick={addLine}>
              {editingLineId ? tr("שמור מנה", "Save item", "Сохранить блюдо", "حفظ الطبق") : tr("הוסף להזמנה", "Add to order", "Добавить к заказу", "أضف إلى الطلب")}
            </button>
            <button type="button" className="secondary-action" disabled={busy} onClick={clearEditor}>{tr("ביטול", "Cancel", "Отмена", "إلغاء")}</button>
          </> : null}
          {context.orderingAvailable === false ? <p role="alert">{tr("ההזמנות אינן זמינות כרגע. הטיוטה נשמרה.", "Ordering is currently unavailable. Your draft is retained.", "Приём заказов сейчас недоступен. Черновик сохранён.", "الطلبات غير متاحة حالياً. تم الاحتفاظ بالمسودة.")}</p> : null}
          {lines.length ? <>
            <ul className="floor-lines">
              {lines.map((line) => <li key={line.lineId}>
                <span>{line.quantity} × <bdi>{line.name}</bdi>
                  {line.optionNames.length ? <span> · <bdi>{line.optionNames.join(", ")}</bdi></span> : null}
                  {line.notes ? <span> · <bdi>{line.notes}</bdi></span> : null}
                  {line.allergyFlag ? <span className="prep-allergy">
                    <strong>⚠ {tr("אלרגיה", "ALLERGY", "АЛЛЕРГИЯ", "حساسية")} · <bdi>{participant?.displayName ?? displayName}</bdi></strong>
                    <span>{allergenList(locale, line.guestAllergens)}</span>
                    {line.allergyText ? <span>{unverifiedAllergy(locale, line.allergyText)}</span> : null}
                  </span> : null}
                </span>
                <span>{money(line.quantity * line.unitPrice)}</span>
                <button className="secondary-action" type="button" disabled={busy || unresolvedAttempt || Boolean(editingLineId)} onClick={() => editLine(line)}>{tr("ערוך", "Edit", "Изменить", "تعديل")}</button>
                <button aria-label={`${tr("הסר", "Remove", "Удалить", "إزالة")} ${line.name}`} className="secondary-action" type="button" disabled={busy || unresolvedAttempt}
                  onClick={() => {
                    setLines(lines.filter((entry) => entry.lineId !== line.lineId));
                    setCheckedQuantity(false);
                    if (editingLineId === line.lineId) clearEditor();
                  }}>{tr("הסר", "Remove", "Удалить", "إزالة")}</button>
            {line.isDrink && (timingOptions.length > 1 || (line.drinkTiming && !timingOptions.includes(line.drinkTiming))) ? <label>
              {tr("תזמון משקאות", "Drink timing", "Когда подать напитки", "توقيت المشروبات")} · <bdi>{line.name}</bdi>
              <select value={line.drinkTiming && timingOptions.includes(line.drinkTiming) ? line.drinkTiming : ""} disabled={busy || unresolvedAttempt} onChange={(event) => {
                const drinkTiming = event.target.value as Timing;
                setLines(lines.map((entry) => entry.lineId === line.lineId ? { ...entry, drinkTiming } : entry));
              }}>
                <option disabled value="">{tr("בחרו תזמון", "Choose timing", "Выберите время", "اختر التوقيت")}</option>
                {timingOptions.map((value) => <option key={value} value={value}>
                  {value === "NOW" ? tr("עכשיו", "Now", "Сейчас", "الآن") : value === "WITH_STARTERS"
                    ? tr("עם הראשונות", "With starters", "С закусками", "مع المقبلات") : tr("עם העיקריות", "With mains", "С основными", "مع الأطباق الرئيسية")}
                </option>)}
              </select>
            </label> : line.isDrink ? <span>{tr("עכשיו", "Now", "Сейчас", "الآن")}</span> : null}
              </li>)}
            </ul>
            {unresolvedAttempt ? <p role="status">{tr("תוצאת השליחה עדיין לא ידועה. נסו לאשר שוב בלי לשנות את ההזמנה.", "The last send result is unknown. Confirm again without editing the order.", "Результат последней отправки неизвестен. Подтвердите снова без изменения заказа.", "نتيجة الإرسال الأخيرة غير معروفة. أكدوا مرة أخرى دون تعديل الطلب.")}</p> : null}
            {unavailable ? <p role="alert">{tr("מנה או תוספת לא זמינה. ערכו או הסירו אותה.", "An item or option is unavailable. Edit or remove it.", "Блюдо или опция недоступны. Измените или удалите их.", "طبق أو خيار غير متاح. عدّلوه أو أزيلوه.")}</p> : null}
            {priceChanged ? <p role="alert">{tr("מחיר השתנה. ערכו את הפריט ובדקו את המחיר המעודכן לפני האישור.", "A price has changed. Edit the item and review the updated price before sending.", "Цена изменилась. Измените позицию и проверьте новую цену перед отправкой.", "تغير السعر. عدّلوا الصنف وراجعوا السعر المحدّث قبل الإرسال.")}</p> : null}
            <strong>{tr("סך הכול", "Total", "Итого", "المجموع")}: {money(lines.reduce((sum, line) => sum + line.quantity * line.unitPrice, 0))}</strong>
            {large.length ? <label className="staff-quantity-check">
              <input type="checkbox" checked={checkedQuantity} disabled={busy || unresolvedAttempt} onChange={(event) => setCheckedQuantity(event.target.checked)} />
              {tr("אישרתי את הכמות עם האורח", "I confirmed the quantity with the diner", "Количество подтверждено гостем", "أكدت الكمية مع الضيف")}: {large.map((row) => `${row.quantity} × ${row.name}`).join(", ")}
            </label> : null}
            <button type="button" className="secondary-action" disabled={blockSend} onClick={() => void submit()}>
              {tr("אישור ושליחה", "Confirm and send", "Подтвердить и отправить", "تأكيد وإرسال")}
            </button>
          </> : null}
        </> : null}
      </div> : null}
    </section>
  );
}
