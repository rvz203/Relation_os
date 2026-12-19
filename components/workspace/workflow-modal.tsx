"use client";
import { useEffect, useRef, useState } from "react";
import { DateTime } from "luxon";
import {
  Check,
  ChevronLeft,
  Flower2,
  LoaderCircle,
  MessageSquare,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  APIError,
  api,
  apiAll,
  fa,
  labels,
  type Person,
  type User,
} from "@/lib/client";
import { DateField, SourceDateFields } from "./date-field";
import {
  flowerSchedule,
  faDate,
  nextOccurrence,
  zonedInstant,
} from "@/lib/calendar";
import { Busy, ErrorBox, PersonPicker } from "./common";
export type Workflow = {
  type:
    | "person"
    | "action"
    | "flower"
    | "interaction"
    | "occasion"
    | "relationship"
    | "reminder"
    | "florist"
    | "sms"
    | "archive"
    | "password";
  person?: Person;
  record?: any;
  event?: any;
};
const titles: Record<Workflow["type"], string> = {
  person: "یک آشنایی تازه",
  action: "برای ارتباط وقت بگذارید",
  flower: "یک گل، یک حال خوب",
  interaction: "ثبت یک تعامل",
  occasion: "یک روز مهم",
  relationship: "یک ارتباط تازه",
  reminder: "تنظیم یادآوری",
  florist: "اطلاعات گلفروش",
  sms: "بررسی پیام گلفروش",
  archive: "بایگانی فرد",
  password: "تغییر رمز عبور",
};
const dataOf = (form: HTMLFormElement) =>
  Object.fromEntries(new FormData(form)) as Record<string, string>;
export function WorkflowModal({
  workflow,
  user,
  onClose,
  onSaved,
}: {
  workflow: Workflow;
  user: User;
  onClose: () => void;
  onSaved: (result?: any) => void;
}) {
  const w = workflow,
    record = w.record ?? {},
    p = w.person;
  const [error, setError] = useState<Error | null>(null),
    [busy, setBusy] = useState(false),
    [person, setPerson] = useState(
      w.type === "relationship"
        ? (record.person_b_id ?? "")
        : (p?.id ?? record.target_person_id ?? record.person_id ?? ""),
    ),
    [parent, setParent] = useState(
      w.type === "relationship"
        ? (record.introduced_by_person_id ?? "")
        : (p?.introduced_by_person_id ?? ""),
    ),
    [source, setSource] = useState(p?.introduction_source ?? "direct");
  const [types, setTypes] = useState<any[]>([]),
    [florists, setFlorists] = useState<any[]>([]),
    [preview, setPreview] = useState<any>(null),
    [flowerDraft, setFlowerDraft] = useState<any>(null),
    [calendar, setCalendar] = useState(record.calendar ?? "jalali"),
    [repeat, setRepeat] = useState(record.recurrence ?? "yearly");
  const [correction, setCorrection] = useState<{
    reason: string;
    message: string;
  } | null>(null);
  const [editingCorrection, setEditingCorrection] = useState(false);
  const [targetPerson, setTargetPerson] = useState<Person | undefined>(p);
  const key = useRef(crypto.randomUUID());
  const flowerCache = useRef<Record<string, string>>({});
  const [dates, setDates] = useState<any[]>([]),
    [dateId, setDateId] = useState(
      w.event?.id ?? record.important_date_id ?? "",
    );
  const [channel, setChannel] = useState(record.channel ?? "in_app"),
    [reminderTarget, setReminderTarget] = useState(
      record.action_id
        ? "action"
        : record.important_date_id
          ? "occasion"
          : "person",
    ),
    [actionTarget, setActionTarget] = useState(record.action_id ?? ""),
    [personActions, setPersonActions] = useState<any[]>([]),
    [occurrence, setOccurrence] = useState(
      w.event?.occurrence_date ?? record.occurrence_date ?? "",
    );
  const zone = user.timezone,
    now = DateTime.now().setZone(zone),
    today = now.toISODate()!;
  const [deliveryDefault, setDeliveryDefault] = useState(
    record.delivery_date || occurrence || now.plus({ days: 1 }).toISODate()!,
  );
  const deliveryEdited = useRef(
    Boolean(record.delivery_date && record.delivery_date !== occurrence),
  );
  const selectOccurrence = (day: string) => {
    setOccurrence(day);
    if (day && !deliveryEdited.current) setDeliveryDefault(day);
  };
  useEffect(() => {
    if (w.type !== "flower") return;
    let active = true;
    if (person && person !== p?.id)
      api<Person>("people/" + person)
        .then((value) => {
          if (active) setTargetPerson(value);
        })
        .catch((e) => {
          if (active) setError(e);
        });
    else setTargetPerson(p);
    return () => {
      active = false;
    };
  }, [person, p, w.type]);
  useEffect(() => {
    if (w.type === "relationship")
      apiAll("relationship-types")
        .then((d) => setTypes(d.items))
        .catch(setError);
    if (w.type === "flower")
      apiAll("florists")
        .then((d) => setFlorists(d.items))
        .catch(setError);
    if (w.type === "sms")
      api("actions/" + record.id + "/sms-preview", "POST", {})
        .then(setPreview)
        .catch(setError);
  }, []);
  useEffect(() => {
    if (["reminder", "action", "flower"].includes(w.type) && person) {
      apiAll("important-dates?person_id=" + person)
        .then((d) => setDates(d.items))
        .catch(setError);
      if (w.type === "reminder")
        apiAll("actions?status=pending&person_id=" + person)
          .then((d) => setPersonActions(d.items))
          .catch(setError);
    }
  }, [person, w.type]);
  const execute = async (work: () => Promise<any>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await work();
      onSaved(result);
    } catch (e) {
      setError(e as Error);
    } finally {
      setBusy(false);
    }
  };
  const toUTC = (value: string) => {
    const dt = DateTime.fromISO(value, { zone });
    if (!dt.isValid) throw new Error("تاریخ و ساعت معتبر نیست.");
    return zonedInstant(value.slice(0, 10), value.slice(11, 16), zone);
  };
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const d = dataOf(e.currentTarget);
    if (w.type === "sms" && editingCorrection) {
      if (busy) return;
      const change = {
        reason: d.reason.trim(),
        message: d.correction_message.trim(),
      };
      setBusy(true);
      setError(null);
      api("actions/" + record.id + "/sms-preview", "POST", {
        correction: change,
      })
        .then((next) => {
          setPreview(next);
          setCorrection(change);
          setEditingCorrection(false);
          key.current = crypto.randomUUID();
        })
        .catch(setError)
        .finally(() => setBusy(false));
      return;
    }
    if (w.type === "sms" && (!preview || preview.send_started)) return;
    if (w.type === "flower" && !flowerDraft) {
      flowerCache.current = d;
      const florist = florists.find((f) => f.id === d.florist_id);
      const delivery = d.delivery_date;
      setFlowerDraft({
        person_id: person,
        action_type: "flower",
        title: d.title || "ارسال گل",
        important_date_id: dateId || null,
        occurrence_date: dateId ? d.occurrence_date || occurrence : null,
        due_at: toUTC(delivery + "T" + (d.delivery_local_time || "10:00")),
        version: record.version,
        flower: {
          florist_id: d.florist_id,
          budget_amount: Number(d.budget_amount),
          currency: d.currency,
          delivery_date: delivery,
          delivery_address: d.delivery_address,
          card_message: d.card_message,
          notes: d.flower_notes,
          delivery_local_time: d.delivery_local_time || null,
        },
        florist,
      });
      return;
    }
    execute(async () => {
      if (w.type === "person")
        return api(
          "people" + (p ? "/" + p.id : ""),
          p ? "PATCH" : "POST",
          {
            ...d,
            display_name: d.display_name,
            introduction_source: source,
            introduced_by_person_id: source === "person" ? parent : null,
            tags: d.tags
              .split(/[,،;]/)
              .map((t) => t.trim())
              .filter(Boolean),
            version: p?.version,
            first_met_on: d.first_met_on || null,
            expertise: d.tags
              .split(/[,،;]/)
              .map((t) => t.trim())
              .filter(Boolean),
            labels: (d.labels ?? "")
              .split(/[,،;]/)
              .map((t) => t.trim())
              .filter(Boolean),
          },
          key.current,
        );
      if (w.type === "action")
        return api(
          "actions" + (record.id ? "/" + record.id : ""),
          record.id ? "PATCH" : "POST",
          {
            ...d,
            person_id: person,
            due_at: toUTC(d.due_at),
            important_date_id: dateId || null,
            occurrence_date: dateId ? d.occurrence_date : null,
            reminder_at: d.reminder_at ? toUTC(d.reminder_at) : null,
            version: record.version,
          },
          key.current,
        );
      if (w.type === "flower") {
        const { florist, ...payload } = flowerDraft;
        return api(
          "actions" + (record.id ? "/" + record.id : ""),
          record.id ? "PATCH" : "POST",
          payload,
          key.current,
        );
      }
      if (w.type === "interaction")
        return api(
          "interactions",
          "POST",
          {
            person_id: person,
            interaction_type: d.interaction_type,
            notes: d.notes,
            occurred_at: toUTC(d.occurred_at),
            direction: d.direction,
          },
          key.current,
        );
      if (w.type === "occasion") {
        const save = (cancel_affected?: string[]) =>
          api(
            "important-dates" + (record.id ? "/" + record.id : ""),
            record.id ? "PATCH" : "POST",
            {
              cancel_affected,
              ...d,
              person_id: person,
              calendar,
              recurrence: repeat,
              original_year: d.original_year ? Number(d.original_year) : null,
              month: Number(d.month),
              day: Number(d.day),
              version: record.version,
            },
            key.current,
          );
        try {
          return await save();
        } catch (e) {
          if (
            e instanceof APIError &&
            e.code === "OCCURRENCE_CONFLICT" &&
            e.fields?.affected &&
            window.confirm(
              [
                e.message,
                ...e.fields.titles,
                "این اقدامات و یادآوری‌های وابسته لغو شوند و تاریخ جدید ذخیره شود؟",
              ].join("\n"),
            )
          )
            return save(e.fields.affected);
          throw e;
        }
      }
      if (w.type === "relationship")
        return api(
          "relationships" + (record.id ? "/" + record.id : ""),
          record.id ? "PATCH" : "POST",
          {
            ...d,
            person_a_id: record.person_a_id ?? p?.id,
            person_b_id: person,
            version: record.version,
            introduced_by_person_id: parent || null,
            start_date: d.start_date || null,
          },
          key.current,
        );
      if (w.type === "florist")
        return api(
          "florists" + (record.id ? "/" + record.id : ""),
          record.id ? "PATCH" : "POST",
          { ...d, is_active: d.is_active === "on", version: record.version },
          key.current,
        );
      if (w.type === "reminder")
        return api(
          "reminders" + (record.id ? "/" + record.id : ""),
          record.id ? "PATCH" : "POST",
          {
            person_id: reminderTarget === "person" ? person : null,
            important_date_id: reminderTarget === "occasion" ? dateId : null,
            action_id: reminderTarget === "action" ? actionTarget : null,
            channel,
            recipient_person_id:
              channel === "sms" && d.recipient === "person" ? person : null,
            message: d.message,
            schedule_mode:
              reminderTarget === "occasion" ? "per_occurrence" : "once",
            scheduled_at:
              reminderTarget === "occasion" ? null : toUTC(d.scheduled_at),
            offset_days: Number(d.offset_days || 0),
            local_time: d.local_time || "09:00",
            timezone: zone,
            version: record.version,
          },
          key.current,
        );
      if (w.type === "sms")
        return api(
          "actions/" + record.id + "/send-now",
          "POST",
          {
            preview_token: preview.preview_token,
            correction: correction ?? undefined,
          },
          key.current,
        );
      if (w.type === "archive")
        return api("people/" + p?.id + "/archive", "POST", {});
      if (w.type === "password") return api("auth/password", "POST", d);
    });
  };
  const occasionField = (
    <>
      <label>
        مناسبت مرتبط
        <select
          value={dateId}
          onChange={(e) => {
            setDateId(e.target.value);
            const date = dates.find((d) => d.id === e.target.value);
            selectOccurrence(date ? (nextOccurrence(date, today) ?? "") : "");
          }}
        >
          <option value="">بدون مناسبت</option>
          {dates.map((d) => (
            <option key={d.id} value={d.id}>
              {d.title}
            </option>
          ))}
        </select>
      </label>
      {dateId && (
        <label>
          نوبت مشخص مناسبت
          <DateField
            key={dateId}
            onChange={selectOccurrence}
            name="occurrence_date"
            required
            calendar={user.ui_calendar}
            defaultValue={occurrence}
            label="نوبت مناسبت"
          />
        </label>
      )}
    </>
  );
  const personField = (label = "شخص") => (
    <PersonPicker
      value={person}
      onChange={(id) => {
        setPerson(id);
        setDateId("");
        setOccurrence("");
        setActionTarget("");
        if (w.type === "flower") {
          setTargetPerson(undefined);
          delete flowerCache.current.delivery_address;
          deliveryEdited.current = false;
          setDeliveryDefault(now.plus({ days: 1 }).toISODate()!);
        }
      }}
      initial={p}
      label={label}
    />
  );
  const btn = (
    <div className="form-footer">
      <button
        type="submit"
        disabled={
          busy ||
          (w.type === "sms" &&
            !editingCorrection &&
            (!preview || preview.send_started))
        }
        className="primary"
      >
        {busy ? (
          <LoaderCircle className="spin" size={16} />
        ) : (
          <Check size={16} />
        )}{" "}
        {w.type === "sms"
          ? editingCorrection
            ? "پیش‌نمایش اصلاحیه"
            : preview?.is_correction
              ? "تأیید و ارسال اصلاحیه"
              : "تأیید متن و گیرنده و ارسال"
          : w.type === "archive"
            ? "بایگانی و توقف برنامه‌ها"
            : "ذخیره اطلاعات"}
      </button>
      {!(w.type === "password" && user.must_change_password) && (
        <button
          type="button"
          className="secondary"
          onClick={onClose}
          disabled={busy}
        >
          انصراف
        </button>
      )}
    </div>
  );
  return (
    <Dialog open onOpenChange={(v) => !v && !busy && onClose()}>
      <DialogContent dir="rtl" className="app-dialog">
        <DialogTitle>
          {w.type === "person" && p
            ? "ویرایش " + p.display_name
            : titles[w.type]}
        </DialogTitle>
        <DialogDescription>
          {w.type === "flower"
            ? "بودجه و نشانی این نوبت را بررسی کنید. پیامک روز قبل از تحویل زمان‌بندی می‌شود."
            : "اطلاعات در فضای شخصی شما ذخیره می‌شوند."}
        </DialogDescription>
        <ErrorBox error={error} />
        {(error as any)?.code === "VERSION_CONFLICT" && (
          <button
            className="secondary"
            onClick={() => onSaved({ reload: true })}
          >
            بازخوانی اطلاعات جدید در فرم
          </button>
        )}
        <form className="form-stack" onSubmit={submit}>
          {w.type === "person" && (
            <>
              <label>
                نام و نام خانوادگی
                <input
                  name="display_name"
                  required
                  autoFocus
                  maxLength={200}
                  defaultValue={p?.display_name}
                  placeholder="مثلاً آرمان نیک‌پی"
                />
              </label>
              <label>
                شماره موبایل{" "}
                <input
                  name="mobile"
                  dir="ltr"
                  defaultValue={p?.mobile ?? ""}
                  placeholder="09…"
                  inputMode="tel"
                />
              </label>
              <label>
                نحوه آشنایی
                <select
                  value={source}
                  onChange={(e) => setSource(e.target.value)}
                >
                  <option value="direct">آشنایی مستقیم</option>
                  <option value="person">معرفی از طریق شخص</option>
                  <option value="unknown">نامشخص</option>
                </select>
              </label>
              {source === "person" && (
                <PersonPicker
                  name="introduced_by_person_id"
                  value={parent}
                  onChange={setParent}
                  label="معرفی‌کننده"
                />
              )}
              <div className="form-two">
                <label>
                  تخصص‌ها
                  <input
                    name="tags"
                    defaultValue={(p?.expertise ?? p?.tags)?.join("، ")}
                    placeholder="با ویرگول جدا کنید"
                  />
                </label>
                <label>
                  اهمیت رابطه
                  <select
                    name="importance_level"
                    defaultValue={p?.importance_level ?? "B"}
                  >
                    <option value="A">A · بسیار مهم</option>
                    <option value="B">B · مهم</option>
                    <option value="C">C · عادی</option>
                  </select>
                </label>
              </div>
              <details open={!!p}>
                <summary>اطلاعات تکمیلی</summary>
                <div className="form-stack">
                  <div className="form-two">
                    <label>
                      نام کوچک
                      <input name="first_name" defaultValue={p?.first_name} />
                    </label>
                    <label>
                      نام خانوادگی
                      <input name="last_name" defaultValue={p?.last_name} />
                    </label>
                  </div>
                  <label>
                    برچسب‌ها
                    <input
                      name="labels"
                      defaultValue={p?.labels?.join("، ")}
                      placeholder="با ویرگول جدا کنید"
                    />
                  </label>
                  <div className="form-two">
                    <label>
                      جنسیت
                      <input name="gender" defaultValue={p?.gender} />
                    </label>
                    <label>
                      کد کشور
                      <input
                        name="country_code"
                        maxLength={2}
                        dir="ltr"
                        defaultValue={p?.country_code}
                        placeholder="IR"
                      />
                    </label>
                  </div>
                  <div className="form-two">
                    <label>
                      صنعت
                      <input name="industry" defaultValue={p?.industry} />
                    </label>
                    <label>
                      حوزه فعالیت
                      <input
                        name="activity_area"
                        defaultValue={p?.activity_area}
                      />
                    </label>
                  </div>
                  <label>
                    تاریخ اولین آشنایی
                    <DateField
                      name="first_met_on"
                      defaultValue={p?.first_met_on}
                      calendar={user.ui_calendar}
                    />
                  </label>
                  <label>
                    توضیحات آشنایی
                    <textarea
                      name="acquaintance_notes"
                      defaultValue={p?.acquaintance_notes}
                    />
                  </label>
                  <div className="form-two">
                    <label>
                      شرکت
                      <input name="company" defaultValue={p?.company} />
                    </label>
                    <label>
                      سمت
                      <input name="job_title" defaultValue={p?.job_title} />
                    </label>
                  </div>
                  <div className="form-two">
                    <label>
                      شهر
                      <input name="city" defaultValue={p?.city} />
                    </label>
                    <label>
                      ایمیل
                      <input
                        name="email"
                        dir="ltr"
                        type="email"
                        defaultValue={p?.email}
                      />
                    </label>
                  </div>
                  <label>
                    نشانی
                    <textarea name="address" defaultValue={p?.address} />
                  </label>
                  <label>
                    یادداشت رابطه
                    <textarea name="notes" defaultValue={p?.notes} />
                  </label>
                  <label>
                    یادداشت خصوصی
                    <textarea
                      name="private_notes"
                      defaultValue={p?.private_notes}
                    />
                  </label>
                </div>
              </details>
            </>
          )}
          {w.type === "action" && (
            <>
              {personField()}
              {occasionField}
              <label>
                عنوان اقدام
                <input
                  name="title"
                  required
                  autoFocus
                  defaultValue={record.title}
                  placeholder="مثلاً هماهنگی دیدار"
                />
              </label>
              <div className="form-two">
                <label>
                  نوع اقدام
                  <select
                    name="action_type"
                    defaultValue={record.action_type ?? "call"}
                  >
                    {[
                      "call",
                      "meeting",
                      "message",
                      "gift",
                      "reminder",
                      "custom",
                    ].map((t) => (
                      <option key={t} value={t}>
                        {labels[t]}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  موعد <small>به وقت {zone}</small>
                  <DateField
                    name="due_at"
                    required
                    time
                    calendar={user.ui_calendar}
                    label="موعد اقدام"
                    defaultValue={
                      record.due_at
                        ? DateTime.fromISO(record.due_at)
                            .setZone(zone)
                            .toFormat("yyyy-MM-dd'T'HH:mm")
                        : now.plus({ hours: 1 }).toFormat("yyyy-MM-dd'T'HH:mm")
                    }
                  />
                </label>
              </div>
              <label>
                یادداشت
                <textarea name="notes" defaultValue={record.notes} />
              </label>
              <label>
                افزودن یادآور این اقدام (اختیاری)
                <DateField
                  name="reminder_at"
                  time
                  calendar={user.ui_calendar}
                  label="یادآور اقدام"
                />
              </label>
              <button
                className="text-button"
                type="button"
                onClick={() => onSaved({ openFlower: true, person_id: person })}
              >
                <Flower2 size={16} />
                ثبت سفارش گل به‌جای این اقدام
              </button>
            </>
          )}
          {w.type === "flower" &&
            (!flowerDraft ? (
              <>
                <div className="steps">
                  <span className="active">
                    <b>۱</b>جزئیات گل
                  </span>
                  <i />
                  <span>
                    <b>۲</b>بررسی و ثبت
                  </span>
                </div>
                {personField("گیرنده گل")}
                {occasionField}
                <label>
                  عنوان سفارش
                  <input
                    name="title"
                    required
                    defaultValue={
                      flowerCache.current.title ??
                      record.title ??
                      (w.event ? "گل " + w.event.title : "ارسال گل")
                    }
                  />
                </label>
                <div className="form-two">
                  <label>
                    بودجه
                    <input
                      name="budget_amount"
                      required
                      type="number"
                      min={1}
                      max={1e12}
                      defaultValue={
                        flowerCache.current.budget_amount ??
                        record.budget_amount ??
                        5000000
                      }
                    />
                  </label>
                  <label>
                    واحد
                    <select
                      name="currency"
                      defaultValue={
                        flowerCache.current.currency ?? record.currency ?? "IRT"
                      }
                    >
                      <option value="IRT">تومان</option>
                      <option value="IRR">ریال</option>
                    </select>
                  </label>
                </div>
                <label>
                  تاریخ تحویل
                  <DateField
                    name="delivery_date"
                    required
                    calendar={user.ui_calendar}
                    label="تحویل گل"
                    key={deliveryDefault}
                    onChange={() => {
                      deliveryEdited.current = true;
                    }}
                    defaultValue={
                      deliveryEdited.current
                        ? (flowerCache.current.delivery_date ?? deliveryDefault)
                        : deliveryDefault
                    }
                  />
                </label>
                <label>
                  نشانی تحویل
                  <textarea
                    name="delivery_address"
                    key={person}
                    disabled={!!person && targetPerson?.id !== person}
                    required
                    rows={2}
                    defaultValue={
                      flowerCache.current.delivery_address ??
                      (record.person_id === person
                        ? record.delivery_address
                        : undefined) ??
                      (targetPerson?.id === person ? targetPerson?.address : "")
                    }
                  />
                </label>
                <label>
                  متن کارت
                  <textarea
                    name="card_message"
                    rows={2}
                    defaultValue={
                      flowerCache.current.card_message ??
                      record.card_message ??
                      "به امید روزهای روشن و اتفاق‌های خوب."
                    }
                  />
                </label>
                <div className="form-two">
                  <label>
                    ساعت تحویل (اختیاری)
                    <input
                      name="delivery_local_time"
                      type="time"
                      defaultValue={
                        flowerCache.current.delivery_local_time ??
                        record.delivery_local_time ??
                        ""
                      }
                    />
                  </label>
                  <label>
                    توضیحات تحویل
                    <textarea
                      name="flower_notes"
                      defaultValue={
                        flowerCache.current.flower_notes ?? record.flower_notes
                      }
                    />
                  </label>
                </div>
                <label>
                  گلفروش
                  <select
                    name="florist_id"
                    required
                    defaultValue={
                      flowerCache.current.florist_id ?? record.florist_id ?? ""
                    }
                  >
                    <option value="">انتخاب کنید</option>
                    {florists
                      .filter((f) => f.is_active)
                      .map((f) => (
                        <option value={f.id} key={f.id}>
                          {f.name} · {f.mobile}
                        </option>
                      ))}
                  </select>
                </label>
                {!florists.some((f) => f.is_active) && (
                  <p className="muted">ابتدا گلفروش را در تنظیمات ثبت کنید.</p>
                )}
                <button
                  type="submit"
                  className="primary full"
                  disabled={!!person && targetPerson?.id !== person}
                >
                  بررسی سفارش <ChevronLeft size={17} />
                </button>
              </>
            ) : (
              <>
                <div className="steps">
                  <span className="complete">
                    <b>
                      <Check size={13} />
                    </b>
                    جزئیات گل
                  </span>
                  <i />
                  <span className="active">
                    <b>۲</b>بررسی و ثبت
                  </span>
                </div>
                <div className="sms-preview">
                  <span>
                    <MessageSquare size={18} />
                    اطلاعاتی که برای گلفروش ارسال خواهد شد
                  </span>
                  <p>
                    گلفروش: {flowerDraft.florist?.name}{" "}
                    <b dir="ltr">{flowerDraft.florist?.mobile}</b>
                  </p>
                  <p>
                    بودجه: {fa(flowerDraft.flower.budget_amount)}{" "}
                    {flowerDraft.flower.currency === "IRT" ? "تومان" : "ریال"}
                  </p>
                  <p>
                    تاریخ تحویل: {faDate(flowerDraft.flower.delivery_date)}{" "}
                    <small dir="ltr">{flowerDraft.flower.delivery_date}</small>
                  </p>
                  <p>گیرنده گل · {targetPerson?.display_name}</p>
                  {flowerDraft.occurrence_date && (
                    <p>
                      مناسبت · {dates.find((d) => d.id === dateId)?.title} ·{" "}
                      {faDate(flowerDraft.occurrence_date)}
                    </p>
                  )}
                  {flowerDraft.occurrence_date &&
                    flowerDraft.occurrence_date !==
                      flowerDraft.flower.delivery_date && (
                      <p className="error-box" role="alert">
                        تاریخ تحویل با تاریخ مناسبت متفاوت است. پیش از ثبت، هر
                        دو تاریخ را بررسی کنید.
                      </p>
                    )}
                  {flowerDraft.flower.delivery_local_time && (
                    <p>ساعت تحویل · {flowerDraft.flower.delivery_local_time}</p>
                  )}
                  {flowerDraft.flower.notes && (
                    <p>توضیحات تحویل · {flowerDraft.flower.notes}</p>
                  )}
                  <p>نشانی: {flowerDraft.flower.delivery_address}</p>
                  <p>کارت: {flowerDraft.flower.card_message || "بدون متن"}</p>
                </div>
                <div className="soft-notice">
                  زمان پیامک:{" "}
                  {faDate(
                    flowerSchedule(
                      flowerDraft.flower.delivery_date,
                      user.florist_send_local_time,
                      zone,
                    ).scheduled_at,
                    { hour: "2-digit", minute: "2-digit" },
                  )}
                  <br />
                  {flowerDraft.flower.delivery_date <= today
                    ? "ثبت در روز تحویل؛ نیاز به ارسال دستی پس از پیش‌نمایش دارد."
                    : `حالت پیامک: ${user.sms_mode === "sandbox" ? "آزمایشی؛ پیام واقعی ارسال نمی‌شود" : "سرویس عملیاتی"}`}
                </div>
                <button
                  type="button"
                  className="text-button"
                  onClick={() => setFlowerDraft(null)}
                >
                  ویرایش جزئیات
                </button>
                {btn}
              </>
            ))}
          {w.type === "interaction" && (
            <>
              {personField()}
              <div className="form-two">
                <label>
                  نوع تعامل
                  <select name="interaction_type" defaultValue="call">
                    {[
                      "call",
                      "meeting",
                      "message",
                      "gift",
                      "flower",
                      "note",
                      "custom",
                    ].map((t) => (
                      <option key={t} value={t}>
                        {labels[t]}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  زمان واقعی تعامل
                  <DateField
                    name="occurred_at"
                    time
                    required
                    calendar={user.ui_calendar}
                    label="تعامل"
                    defaultValue={now.toFormat("yyyy-MM-dd'T'HH:mm")}
                  />
                </label>
              </div>
              <label>
                جهت تعامل
                <select name="direction">
                  <option value="outgoing">از طرف من</option>
                  <option value="incoming">از طرف شخص</option>
                </select>
              </label>
              <label>
                شرح تعامل
                <textarea name="notes" autoFocus required rows={4} />
              </label>
              <p className="muted">
                یادداشت در محاسبه آخرین تماس مستقیم اثر ندارد.
              </p>
            </>
          )}
          {w.type === "occasion" && (
            <>
              {personField()}
              <label>
                عنوان مناسبت
                <input
                  name="title"
                  required
                  defaultValue={record.title}
                  placeholder="تولد، سالگرد همکاری و…"
                />
              </label>
              <div className="form-two">
                <label>
                  نوع
                  <select name="kind" defaultValue={record.kind ?? "birthday"}>
                    <option value="birthday">تولد</option>
                    <option value="anniversary">سالگرد</option>
                    <option value="custom">سفارشی</option>
                  </select>
                </label>
                <label>
                  تقویم
                  <select
                    value={calendar}
                    onChange={(e) => setCalendar(e.target.value)}
                  >
                    <option value="jalali">هجری شمسی</option>
                    <option value="gregorian">میلادی</option>
                  </select>
                </label>
              </div>
              <label>
                تکرار
                <select
                  value={repeat}
                  onChange={(e) => setRepeat(e.target.value)}
                >
                  <option value="yearly">هر سال</option>
                  <option value="none">یک‌باره</option>
                </select>
              </label>
              <SourceDateFields
                calendar={calendar}
                record={record}
                repeat={repeat}
              />
              <label>
                یادداشت مناسبت
                <textarea name="notes" defaultValue={record.notes} />
              </label>
              <label>
                روز کبیسه در سال غیرکبیسه
                <select
                  name="leap_policy"
                  defaultValue={record.leap_policy ?? "last_valid_day"}
                >
                  <option value="last_valid_day">آخرین روز معتبر ماه</option>
                  <option value="skip">انتظار تا سال کبیسه بعدی</option>
                </select>
              </label>
            </>
          )}
          {w.type === "relationship" && (
            <>
              <p className="muted">
                از طرف {p?.display_name ?? record.person_a_name}؛ در رابطه
                جهت‌دار، این شخص مبدأ است.
              </p>
              {personField("طرف رابطه")}
              <PersonPicker
                name="relationship_introducer"
                value={parent}
                onChange={setParent}
                label="معرفی‌کننده رابطه (اختیاری)"
                required={false}
              />
              <label>
                شروع رابطه
                <DateField
                  name="start_date"
                  defaultValue={record.start_date}
                  calendar={user.ui_calendar}
                />
              </label>
              <label>
                نوع رابطه
                <select
                  name="relationship_type_id"
                  required
                  defaultValue={record.relationship_type_id ?? ""}
                >
                  <option value="">انتخاب کنید</option>
                  {types.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                      {t.is_directed ? " ← " + t.reverse_label : ""}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                یادداشت
                <textarea name="notes" defaultValue={record.notes} />
              </label>
            </>
          )}
          {w.type === "florist" && (
            <>
              <label>
                نام گلفروش
                <input
                  name="name"
                  autoFocus
                  required
                  defaultValue={record.name}
                />
              </label>
              <label>
                موبایل
                <input
                  name="mobile"
                  dir="ltr"
                  required
                  defaultValue={record.mobile}
                />
              </label>
              <label>
                توضیحات
                <textarea name="notes" defaultValue={record.notes} />
              </label>
              <label className="check-label">
                <input
                  type="checkbox"
                  name="is_active"
                  defaultChecked={record.is_active ?? true}
                />
                فعال
              </label>
            </>
          )}
          {w.type === "reminder" && (
            <>
              {personField()}
              <label>
                هدف یادآوری
                <select
                  value={reminderTarget}
                  onChange={(e) => setReminderTarget(e.target.value)}
                >
                  <option value="person">شخص · یک‌باره</option>
                  <option value="occasion">مناسبت · هر نوبت</option>
                  <option value="action">اقدام · یک‌باره</option>
                </select>
              </label>
              {reminderTarget === "occasion" && (
                <label>
                  مناسبت
                  <select
                    required
                    value={dateId}
                    onChange={(e) => setDateId(e.target.value)}
                  >
                    <option value="">انتخاب کنید</option>
                    {dates.map((d) => (
                      <option value={d.id} key={d.id}>
                        {d.title}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {reminderTarget === "action" && (
                <label>
                  اقدام
                  <select
                    required
                    value={actionTarget}
                    onChange={(e) => setActionTarget(e.target.value)}
                  >
                    <option value="">انتخاب کنید</option>
                    {personActions.map((a) => (
                      <option value={a.id} key={a.id}>
                        {a.title}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {reminderTarget === "occasion" ? (
                <div className="form-two">
                  <label>
                    فاصله روز (منفی یعنی قبل)
                    <input
                      name="offset_days"
                      type="number"
                      min={-365}
                      max={365}
                      defaultValue={record.offset_days ?? -1}
                    />
                  </label>
                  <label>
                    ساعت
                    <input
                      name="local_time"
                      type="time"
                      required
                      defaultValue={record.local_time ?? "09:00"}
                    />
                  </label>
                </div>
              ) : (
                <label>
                  موعد
                  <DateField
                    name="scheduled_at"
                    time
                    required
                    calendar={user.ui_calendar}
                    defaultValue={
                      record.scheduled_at
                        ? DateTime.fromISO(record.scheduled_at)
                            .setZone(zone)
                            .toFormat("yyyy-MM-dd'T'HH:mm")
                        : now.plus({ days: 1 }).toFormat("yyyy-MM-dd'T'HH:mm")
                    }
                  />
                </label>
              )}
              <div className="form-two">
                <label>
                  کانال
                  <select
                    value={channel}
                    onChange={(e) => setChannel(e.target.value)}
                  >
                    <option value="in_app">اعلان داخل برنامه</option>
                    <option value="sms">پیامک</option>
                  </select>
                </label>
                <label>
                  گیرنده پیامک
                  <select
                    name="recipient"
                    disabled={channel === "in_app"}
                    defaultValue={
                      record.recipient_person_id ? "person" : "user"
                    }
                  >
                    <option value="user">خودم</option>
                    <option value="person">شخص انتخاب‌شده</option>
                  </select>
                </label>
              </div>
              <label>
                متن یادآوری
                <textarea
                  name="message"
                  required
                  rows={3}
                  defaultValue={record.message}
                />
              </label>
              <p className="muted">
                منطقه زمانی: {zone}. اعلان داخل برنامه همیشه به حساب شما می‌رسد.
              </p>
            </>
          )}
          {w.type === "sms" && editingCorrection && (
            <>
              <p className="soft-notice">
                پیام اولیه تغییر نمی‌کند. فقط متن اصلاحیه و شماره سفارش برای
                گلفروش ارسال می‌شود.
              </p>
              <label>
                دلیل اصلاح (خصوصی)
                <input
                  name="reason"
                  required
                  maxLength={500}
                  defaultValue={correction?.reason}
                />
              </label>
              <label>
                متن اصلاحیه برای گلفروش
                <textarea
                  rows={4}
                  name="correction_message"
                  required
                  maxLength={1200}
                  defaultValue={correction?.message}
                />
              </label>
            </>
          )}
          {w.type === "sms" &&
            !editingCorrection &&
            (!preview && !error ? (
              <Busy />
            ) : (
              preview && (
                <>
                  <div className="sms-preview">
                    <span>
                      <MessageSquare size={18} />
                      گیرنده واقعی پیام: <b dir="ltr">{preview.to}</b>
                    </span>
                    <p className="pre-wrap">{preview.text}</p>
                  </div>
                  <div className="soft-notice">
                    {preview.mode === "sandbox"
                      ? "حالت آزمایشی؛ هیچ پیامک واقعی ارسال نمی‌شود."
                      : "با تأیید، این متن و نشانی برای گلفروش ارسال می‌شوند."}
                    <br />
                    پذیرش پیام توسط سرویس، به معنی تحویل گل یا پیام نیست.
                    {preview.is_correction && (
                      <p>دلیل اصلاح · {correction?.reason}</p>
                    )}
                    {preview.can_correct && (
                      <button
                        type="button"
                        className="secondary"
                        onClick={() => {
                          setError(null);
                          setEditingCorrection(true);
                        }}
                      >
                        {preview.is_correction
                          ? "ویرایش اصلاحیه"
                          : "ثبت اصلاحیه سفارش"}
                      </button>
                    )}
                    {preview.send_started && (
                      <p>
                        ارسال آغاز شده است؛ پیام اولیه دوباره ارسال نمی‌شود.
                      </p>
                    )}
                  </div>
                </>
              )
            ))}
          {w.type === "archive" && (
            <p>
              «{p?.display_name}» بایگانی می‌شود. اقدامات باز و یادآوری‌های
              آینده متوقف می‌شوند و تاریخچه حفظ خواهد شد.
            </p>
          )}
          {w.type === "password" && (
            <>
              <label>
                رمز فعلی
                <input
                  name="current_password"
                  type="password"
                  required
                  autoComplete="current-password"
                />
              </label>
              <label>
                رمز جدید <small>حداقل ۱۲ نویسه</small>
                <input
                  name="new_password"
                  type="password"
                  required
                  minLength={12}
                  autoComplete="new-password"
                />
              </label>
              <p className="muted">
                پس از تغییر رمز، همه نشست‌ها بسته می‌شوند.
              </p>
            </>
          )}
          {w.type !== "flower" && btn}
        </form>
      </DialogContent>
    </Dialog>
  );
}
