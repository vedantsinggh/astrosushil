'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { apiErrorMessage } from '../../lib/api/uploads';
import {
  AdminWebinarItem,
  WebinarAccessType,
  WebinarLifecycleStatus,
  WebinarPublicationStatus,
  createWebinar,
  updateWebinar,
} from '../../lib/api/webinars';
import { Notice, labelStyle } from '../catalogue/ui';
import { UploadField, UploadedFileRef } from '../uploads/UploadField';

const COMMON_TIMEZONES = [
  'Asia/Kolkata',
  'UTC',
  'America/New_York',
  'America/Los_Angeles',
  'Europe/London',
  'Asia/Dubai',
  'Asia/Singapore',
  'Australia/Sydney',
];

const VALID_TRANSITIONS: Record<WebinarLifecycleStatus, WebinarLifecycleStatus[]> = {
  SCHEDULED: ['SCHEDULED', 'LIVE', 'CANCELLED'],
  LIVE: ['LIVE', 'COMPLETED', 'CANCELLED'],
  COMPLETED: ['COMPLETED'],
  CANCELLED: ['CANCELLED'],
};

function toDateAndTimeInputs(iso: string | null | undefined): { date: string; time: string } {
  if (!iso) return { date: '', time: '18:00' };
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return { date: '', time: '18:00' };
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    time: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
  };
}

function toDatetimeLocalValue(iso: string | null | undefined): string {
  if (!iso) return '';
  const { date, time } = toDateAndTimeInputs(iso);
  return date && time ? `${date}T${time}` : '';
}

function getTodayDateInput(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function getCurrentTimeInput(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function WebinarForm({ initial }: { initial?: AdminWebinarItem }) {
  const router = useRouter();
  const isEdit = Boolean(initial);
  const initialStart = toDateAndTimeInputs(initial?.scheduledStartAt);

  const [title, setTitle] = useState(initial?.title ?? '');
  const [shortDescription, setShortDescription] = useState(initial?.shortDescription ?? '');
  const [detailedDescription, setDetailedDescription] = useState(initial?.detailedDescription ?? '');
  const [banner, setBanner] = useState<UploadedFileRef | null>(
    initial?.bannerImageUrl || initial?.bannerImageKey
      ? { url: initial.bannerImageUrl ?? null, key: initial.bannerImageKey ?? null }
      : null
  );
  const [speakerName, setSpeakerName] = useState(initial?.speakerName ?? 'Acharya Sushil');
  const [speakerDescription, setSpeakerDescription] = useState(initial?.speakerDescription ?? '');

  const [scheduleDate, setScheduleDate] = useState(initialStart.date);
  const [scheduleTime, setScheduleTime] = useState(initialStart.time);
  const [timezone, setTimezone] = useState(initial?.timezone ?? 'Asia/Kolkata');
  const [durationMinutes, setDurationMinutes] = useState(String(initial?.durationMinutes ?? 60));

  const [accessType, setAccessType] = useState<WebinarAccessType>(initial?.accessType ?? 'FREE');
  const [priceRupees, setPriceRupees] = useState(
    initial && initial.pricePaise > 0 ? String(initial.pricePaise / 100) : ''
  );
  const [currency, setCurrency] = useState(initial?.currency ?? 'INR');
  const [salesDeadlineLocal, setSalesDeadlineLocal] = useState(toDatetimeLocalValue(initial?.salesDeadlineAt));

  const [zoomMeetingUrl, setZoomMeetingUrl] = useState(initial?.zoomMeetingUrl ?? '');
  const [publicationStatus, setPublicationStatus] = useState<WebinarPublicationStatus>(
    initial?.publicationStatus ?? 'DRAFT'
  );
  const [lifecycleStatus, setLifecycleStatus] = useState<WebinarLifecycleStatus>(
    initial?.lifecycleStatus ?? 'SCHEDULED'
  );

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const validate = (): string | null => {
    if (title.trim().length < 3) return 'Webinar title must be at least 3 characters.';
    if (!shortDescription.trim()) return 'Short description is required.';
    if (!detailedDescription.trim()) return 'Detailed description is required.';
    if (speakerName.trim().length < 2) return 'Speaker name is required.';
    if (!scheduleDate || !scheduleTime) return 'Scheduled date and start time are required.';
    const scheduledDateTime = new Date(`${scheduleDate}T${scheduleTime}:00`);
    if (Number.isNaN(scheduledDateTime.getTime())) {
      return 'Scheduled date and start time are invalid.';
    }
    const scheduleChanged = !isEdit || scheduleDate !== initialStart.date || scheduleTime !== initialStart.time;
    if (scheduleChanged && scheduledDateTime.getTime() <= Date.now()) {
      return 'Scheduled date and time cannot be in the past.';
    }
    const dur = Number(durationMinutes);
    if (!Number.isInteger(dur) || dur < 1 || dur > 1440) {
      return 'Duration must be a whole number between 1 and 1440 minutes.';
    }
    if (accessType === 'PAID') {
      const rupees = Number(priceRupees);
      if (!Number.isFinite(rupees) || rupees <= 0) {
        return 'Paid webinars must have a positive price.';
      }
    }
    if (zoomMeetingUrl.trim()) {
      try {
        const parsed = new URL(zoomMeetingUrl.trim());
        if (parsed.protocol !== 'https:') {
          return 'Meeting URL must use https://.';
        }
      } catch {
        return 'Meeting URL is not a valid URL.';
      }
    }
    return null;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const validationErr = validate();
    if (validationErr) {
      setError(validationErr);
      return;
    }

    const scheduledIso = new Date(`${scheduleDate}T${scheduleTime}:00`).toISOString();
    const pricePaise = accessType === 'PAID' ? Math.round(Number(priceRupees) * 100) : 0;
    const salesDeadlineAt =
      accessType === 'PAID' && salesDeadlineLocal ? new Date(salesDeadlineLocal).toISOString() : null;

    const payload: Record<string, unknown> = {
      title: title.trim(),
      shortDescription: shortDescription.trim(),
      detailedDescription: detailedDescription.trim(),
      bannerImageUrl: banner?.url ?? null,
      bannerImageKey: banner?.key ?? null,
      speakerName: speakerName.trim(),
      speakerDescription: speakerDescription.trim() || null,
      scheduledStartAt: scheduledIso,
      durationMinutes: Number(durationMinutes),
      timezone: timezone.trim(),
      zoomMeetingUrl: zoomMeetingUrl.trim() || null,
      accessType,
      pricePaise,
      currency: currency.trim().toUpperCase(),
      salesDeadlineAt,
      ...(isEdit ? { lifecycleStatus } : { publicationStatus }),
    };

    setSaving(true);
    try {
      if (isEdit && initial) {
        await updateWebinar(initial.id, payload);
        router.push('/webinars?saved=updated');
      } else {
        await createWebinar(payload);
        router.push('/webinars?saved=created');
      }
    } catch (err) {
      setError(apiErrorMessage(err, isEdit ? 'Failed to update webinar' : 'Failed to create webinar'));
    } finally {
      setSaving(false);
    }
  };

  const allowedLifecycles = initial ? VALID_TRANSITIONS[initial.lifecycleStatus] : ['SCHEDULED'];
  const todayDate = getTodayDateInput();
  const nowTime = getCurrentTimeInput();
  const enforceFuturePicker = !isEdit || initialStart.date >= todayDate || scheduleDate !== initialStart.date;

  return (
    <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      {error && <Notice kind="error">{error}</Notice>}

      {/* 1. Basic Information */}
      <div className="card">
        <h2 style={{ fontSize: '1.05rem', fontWeight: 600, marginBottom: '1rem' }}>1. Basic Information</h2>
        <div style={{ display: 'grid', gap: '1rem' }}>
          <div>
            <label htmlFor="webinar-title" style={labelStyle}>Webinar Title *</label>
            <input
              id="webinar-title"
              className="input-control"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Brihaspati Nandi Nadi Live Workshop"
              required
            />
          </div>

          <div>
            <label htmlFor="webinar-short-desc" style={labelStyle}>Short Description *</label>
            <input
              id="webinar-short-desc"
              className="input-control"
              value={shortDescription}
              onChange={(e) => setShortDescription(e.target.value)}
              placeholder="Concise summary shown in webinar cards"
              maxLength={500}
              required
            />
          </div>

          <div>
            <label htmlFor="webinar-detail-desc" style={labelStyle}>Detailed Description *</label>
            <textarea
              id="webinar-detail-desc"
              className="input-control"
              rows={5}
              value={detailedDescription}
              onChange={(e) => setDetailedDescription(e.target.value)}
              placeholder="Full agenda, topics covered, and learning outcomes"
              required
            />
          </div>

          <UploadField
            purpose="webinar"
            label="Thumbnail / Banner Image"
            hint="Recommended 16:9 image (JPEG, PNG, WebP, or GIF, up to 10 MB)"
            value={banner}
            onChange={setBanner}
          />

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem' }}>
            <div>
              <label htmlFor="webinar-speaker" style={labelStyle}>Speaker Name *</label>
              <input
                id="webinar-speaker"
                className="input-control"
                value={speakerName}
                onChange={(e) => setSpeakerName(e.target.value)}
                required
              />
            </div>
            <div>
              <label htmlFor="webinar-speaker-bio" style={labelStyle}>Speaker Profile</label>
              <input
                id="webinar-speaker-bio"
                className="input-control"
                value={speakerDescription}
                onChange={(e) => setSpeakerDescription(e.target.value)}
                placeholder="Credentials and experience"
              />
            </div>
          </div>
        </div>
      </div>

      {/* 2. Scheduling */}
      <div className="card">
        <h2 style={{ fontSize: '1.05rem', fontWeight: 600, marginBottom: '1rem' }}>2. Scheduling</h2>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '1rem' }}>
          <div>
            <label htmlFor="webinar-date" style={labelStyle}>Date *</label>
            <input
              id="webinar-date"
              type="date"
              className="input-control"
              min={enforceFuturePicker ? todayDate : undefined}
              value={scheduleDate}
              onChange={(e) => setScheduleDate(e.target.value)}
              required
            />
          </div>
          <div>
            <label htmlFor="webinar-time" style={labelStyle}>Start Time *</label>
            <input
              id="webinar-time"
              type="time"
              className="input-control"
              min={enforceFuturePicker && scheduleDate === todayDate ? nowTime : undefined}
              value={scheduleTime}
              onChange={(e) => setScheduleTime(e.target.value)}
              required
            />
          </div>
          <div>
            <label htmlFor="webinar-tz" style={labelStyle}>Timezone *</label>
            <select
              id="webinar-tz"
              className="input-control"
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
            >
              {COMMON_TIMEZONES.map((tz) => (
                <option key={tz} value={tz}>{tz}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="webinar-duration" style={labelStyle}>Duration (minutes) *</label>
            <input
              id="webinar-duration"
              type="number"
              min={1}
              max={1440}
              className="input-control"
              value={durationMinutes}
              onChange={(e) => setDurationMinutes(e.target.value)}
              required
            />
          </div>
        </div>
      </div>

      {/* 3. Access Configuration */}
      <div className="card">
        <h2 style={{ fontSize: '1.05rem', fontWeight: 600, marginBottom: '1rem' }}>3. Access Configuration</h2>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem' }}>
          <div>
            <label htmlFor="webinar-access-type" style={labelStyle}>Access Type *</label>
            <select
              id="webinar-access-type"
              className="input-control"
              value={accessType}
              onChange={(e) => setAccessType(e.target.value as WebinarAccessType)}
            >
              <option value="FREE">Free (Open to all authenticated users)</option>
              <option value="PAID">Paid (Requires verified Razorpay purchase)</option>
            </select>
          </div>

          {accessType === 'PAID' && (
            <>
              <div>
                <label htmlFor="webinar-price" style={labelStyle}>Price ({currency}) *</label>
                <input
                  id="webinar-price"
                  type="number"
                  min={1}
                  step="1"
                  className="input-control"
                  value={priceRupees}
                  onChange={(e) => setPriceRupees(e.target.value)}
                  placeholder="e.g. 999"
                  required
                />
              </div>
              <div>
                <label htmlFor="webinar-currency" style={labelStyle}>Currency *</label>
                <select
                  id="webinar-currency"
                  className="input-control"
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                >
                  <option value="INR">INR</option>
                  <option value="USD">USD</option>
                </select>
              </div>
              <div>
                <label htmlFor="webinar-deadline" style={labelStyle}>Sales Deadline (optional)</label>
                <input
                  id="webinar-deadline"
                  type="datetime-local"
                  className="input-control"
                  value={salesDeadlineLocal}
                  onChange={(e) => setSalesDeadlineLocal(e.target.value)}
                />
              </div>
            </>
          )}
        </div>
      </div>

      {/* 4. Meeting Link */}
      <div className="card">
        <h2 style={{ fontSize: '1.05rem', fontWeight: 600, marginBottom: '0.5rem' }}>4. Meeting Link</h2>
        <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginBottom: '0.85rem' }}>
          Any HTTPS meeting link works (Zoom, Google Meet, Teams, etc.). The link is never returned in public discovery or admin listing APIs. It is only shared with entitled users.
        </p>
        <div>
          <label htmlFor="webinar-zoom" style={labelStyle}>Meeting URL</label>
          <input
            id="webinar-zoom"
            type="url"
            className="input-control"
            value={zoomMeetingUrl}
            onChange={(e) => setZoomMeetingUrl(e.target.value)}
            placeholder="https://meet.google.com/... or https://zoom.us/j/..."
          />
        </div>
      </div>

      {/* 5. Publication & Lifecycle */}
      <div className="card">
        <h2 style={{ fontSize: '1.05rem', fontWeight: 600, marginBottom: '1rem' }}>5. Publication & Lifecycle</h2>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem' }}>
          {!isEdit ? (
            <div>
              <label htmlFor="webinar-pub-status" style={labelStyle}>Initial Publication Status</label>
              <select
                id="webinar-pub-status"
                className="input-control"
                value={publicationStatus}
                onChange={(e) => setPublicationStatus(e.target.value as WebinarPublicationStatus)}
              >
                <option value="DRAFT">Draft</option>
                <option value="PUBLISHED">Publish immediately</option>
              </select>
            </div>
          ) : (
            <div>
              <label htmlFor="webinar-lifecycle" style={labelStyle}>Lifecycle Status</label>
              <select
                id="webinar-lifecycle"
                className="input-control"
                value={lifecycleStatus}
                onChange={(e) => setLifecycleStatus(e.target.value as WebinarLifecycleStatus)}
              >
                {allowedLifecycles.map((st) => (
                  <option key={st} value={st}>{st}</option>
                ))}
              </select>
            </div>
          )}
        </div>
      </div>

      <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end' }}>
        <button type="button" className="btn btn-secondary" onClick={() => router.push('/webinars')}>
          Cancel
        </button>
        <button type="submit" className="btn btn-primary" disabled={saving}>
          {saving ? 'Saving…' : isEdit ? 'Save Changes' : 'Create Webinar'}
        </button>
      </div>
    </form>
  );
}
