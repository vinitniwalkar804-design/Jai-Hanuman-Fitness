import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { BrowserMultiFormatReader, type IScannerControls } from '@zxing/browser';
import { FormField, SelectField, TextAreaField } from '../components/catalog/Fields';
import { Badge } from '../components/ui/Badge';
import { PageHeader } from '../components/ui/PageHeader';
import { Panel } from '../components/ui/Panel';
import { manualCheckIn as createManualCheckIn, scanAttendance } from '../lib/attendance';
import type { Attendance } from '../lib/attendance';
import { catalogApi } from '../lib/catalog';
import type { BranchOption } from '../lib/catalog';
import { getErrorMessage } from '../lib/errors';
import { membersApi } from '../lib/members';
import type { Member } from '../lib/members';
import { useDocumentTitle } from '../lib/useDocumentTitle';

function formatDateTime(value: string): string {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(value));
}

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return getErrorMessage(error, fallback);
}

function cameraFailureMessage(error: unknown): string {
  if (error instanceof Error) {
    if (['NotAllowedError', 'PermissionDeniedError', 'SecurityError'].includes(error.name)) {
      return 'Camera permission was denied. Allow camera access in your browser or enter the token manually.';
    }
    if (['NotFoundError', 'DevicesNotFoundError', 'OverconstrainedError'].includes(error.name)) {
      return 'No suitable camera was found. Use the manual token field below.';
    }
    if (['NotReadableError', 'TrackStartError'].includes(error.name)) {
      return 'The camera is unavailable or in use. Use the manual token field below.';
    }
  }
  return errorMessage(error, 'Camera access failed. Use the manual token field below.');
}

function AttendanceResult({ attendance }: { attendance: Attendance }) {
  return (
    <div className="attendance-result">
      <div>
        <p className="eyebrow">Check-in recorded</p>
        <h3>{attendance.member?.fullName ?? attendance.member?.memberCode ?? 'Member'}</h3>
        <p className="cell-muted">
          {attendance.member?.memberCode ?? '—'} · {attendance.branch?.name ?? 'Branch'}
        </p>
      </div>
      <div className="attendance-result__meta">
        <Badge tone={attendance.status === 'present' ? 'brand' : 'neutral'}>
          {attendance.status === 'present' ? 'In gym' : attendance.status}
        </Badge>
        <span className="cell-muted">{formatDateTime(attendance.checkInAt)}</span>
      </div>
    </div>
  );
}

export default function AttendanceScannerPage() {
  useDocumentTitle('Attendance scanner');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const controlsRef = useRef<IScannerControls | null>(null);
  const scanLockRef = useRef(false);
  const startLockRef = useRef(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [scanBusy, setScanBusy] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanResult, setScanResult] = useState<Attendance | null>(null);
  const [manualToken, setManualToken] = useState('');

  const [branches, setBranches] = useState<BranchOption[]>([]);
  const [memberSearch, setMemberSearch] = useState('');
  const [memberResults, setMemberResults] = useState<Member[]>([]);
  const [memberSearching, setMemberSearching] = useState(false);
  const [manualMember, setManualMember] = useState<Member | null>(null);
  const [manualBranchId, setManualBranchId] = useState('');
  const [manualCheckInAt, setManualCheckInAt] = useState('');
  const [manualNotes, setManualNotes] = useState('');
  const [manualBusy, setManualBusy] = useState(false);
  const [manualError, setManualError] = useState<string | null>(null);
  const [manualResult, setManualResult] = useState<Attendance | null>(null);

  useEffect(() => {
    let cancelled = false;

    catalogApi
      .listBranches({ limit: 100 })
      .then((result) => {
        if (!cancelled) {
          setBranches(result.items.filter((branch) => branch.isActive));
        }
      })
      .catch(() => {
        if (!cancelled) {
          setBranches([]);
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(
    () => () => {
      controlsRef.current?.stop();
      controlsRef.current = null;
    },
    [],
  );

  async function submitToken(token: string) {
    setScanBusy(true);
    setScanError(null);
    setScanResult(null);

    try {
      const attendance = await scanAttendance(token);
      setScanResult(attendance);
      setManualToken('');
    } catch (error) {
      setScanError(getErrorMessage(error, 'The QR code could not be checked in.'));
      scanLockRef.current = false;
    } finally {
      setScanBusy(false);
    }
  }

  async function startCamera() {
    if (startLockRef.current) {
      return;
    }
    if (!videoRef.current) {
      setCameraError('Camera preview is not ready.');
      return;
    }

    startLockRef.current = true;
    setCameraStarting(true);
    setCameraError(null);
    setScanError(null);
    setScanResult(null);
    scanLockRef.current = false;

    const reader = new BrowserMultiFormatReader();

    try {
      const controls = await reader.decodeFromConstraints(
        { video: { facingMode: { ideal: 'environment' } } },
        videoRef.current,
        (result, _error, callbackControls) => {
          if (!result || scanLockRef.current) {
            return;
          }

          scanLockRef.current = true;
          callbackControls.stop();
          controlsRef.current = null;
          setCameraActive(false);
          void submitToken(result.getText());
        },
      );

      if (scanLockRef.current) {
        controls.stop();
      } else {
        controlsRef.current = controls;
        setCameraActive(true);
      }
    } catch (error) {
      setCameraError(cameraFailureMessage(error));
    } finally {
      startLockRef.current = false;
      setCameraStarting(false);
    }
  }

  function stopCamera() {
    controlsRef.current?.stop();
    controlsRef.current = null;
    scanLockRef.current = false;
    setCameraActive(false);
  }

  async function onSearchMembers(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (memberSearch.trim().length < 2) {
      setManualError('Enter at least two characters to search for a member.');
      return;
    }

    setMemberSearching(true);
    setManualError(null);

    try {
      const result = await membersApi.listMembers({
        search: memberSearch.trim(),
        status: 'active',
        limit: 5,
      });
      setMemberResults(result.items);
      if (result.items.length === 0) {
        setManualError('No active members matched that search.');
      }
    } catch (error) {
      setManualError(getErrorMessage(error, 'Member search failed.'));
    } finally {
      setMemberSearching(false);
    }
  }

  function selectMember(member: Member) {
    setManualMember(member);
    setManualBranchId(member.branch?.id ?? '');
    setMemberResults([]);
    setManualError(null);
  }

  async function onManualCheckIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!manualMember) {
      setManualError('Select a member before recording a manual check-in.');
      return;
    }

    setManualBusy(true);
    setManualError(null);
    setManualResult(null);

    try {
      const attendance = await createManualCheckIn({
        memberId: manualMember.id,
        branchId: manualBranchId || undefined,
        checkInAt: manualCheckInAt ? new Date(manualCheckInAt).toISOString() : undefined,
        notes: manualNotes.trim() || undefined,
      });
      setManualResult(attendance);
      setManualNotes('');
      setManualCheckInAt('');
    } catch (error) {
      setManualError(getErrorMessage(error, 'The manual check-in could not be recorded.'));
    } finally {
      setManualBusy(false);
    }
  }

  return (
    <section className="page">
      <PageHeader
        eyebrow="Operations"
        title="Attendance scanner"
        lede="Scan a member's rotating QR code or record a manual check-in when the camera is unavailable."
        actions={
          <Link className="button button--ghost button--small" to="/attendance">
            Attendance dashboard
          </Link>
        }
      />

      <div className="scanner-grid">
        <Panel className="scanner-panel">
          <div className="catalog-form__heading">
            <div>
              <p className="eyebrow">Camera</p>
              <h2>Scan member QR</h2>
              <p className="cell-muted">The camera stays on this device.</p>
            </div>
            <Badge tone={cameraActive ? 'brand' : 'neutral'}>
              {cameraActive ? 'Scanning' : 'Camera off'}
            </Badge>
          </div>

          <div className="scanner-frame">
            <video ref={videoRef} className="scanner-video" muted playsInline />
            {!cameraActive ? (
              <div className="scanner-frame__overlay">
                <p>Point the rear camera at the member's attendance QR.</p>
              </div>
            ) : (
              <div className="scanner-reticle" aria-hidden="true" />
            )}
          </div>

          {cameraError ? (
            <div className="alert alert--error" role="alert">
              {cameraError}
            </div>
          ) : null}
          {scanError ? (
            <div className="alert alert--error" role="alert">
              {scanError}
            </div>
          ) : null}
          {scanBusy ? <p className="cell-muted">Recording check-in…</p> : null}

          <div className="row-actions">
            {cameraActive ? (
              <button
                type="button"
                className="button button--ghost button--small"
                onClick={stopCamera}
              >
                Stop camera
              </button>
            ) : (
              <button
                type="button"
                className="button button--small"
                disabled={cameraStarting || scanBusy}
                onClick={() => void startCamera()}
              >
                {cameraStarting ? 'Starting camera…' : 'Start camera'}
              </button>
            )}
          </div>

          <form
            className="catalog-search scanner-token-form"
            onSubmit={(event) => {
              event.preventDefault();
              if (manualToken.trim()) {
                void submitToken(manualToken.trim());
              }
            }}
          >
            <FormField
              label="Manual QR token"
              value={manualToken}
              onChange={(event) => setManualToken(event.target.value)}
              placeholder="Paste the token shown in the member QR"
              hint="Use this only when the camera cannot read the code."
            />
            <button
              type="submit"
              className="button button--small"
              disabled={scanBusy || manualToken.trim().length < 16}
            >
              Check in token
            </button>
          </form>

          {scanResult ? <AttendanceResult attendance={scanResult} /> : null}
        </Panel>

        <Panel className="scanner-panel">
          <div className="catalog-form__heading">
            <div>
              <p className="eyebrow">Fallback</p>
              <h2>Manual check-in</h2>
              <p className="cell-muted">
                Search for an active member and record a staff-assisted visit.
              </p>
            </div>
          </div>

          {manualError ? (
            <div className="alert alert--error" role="alert">
              {manualError}
            </div>
          ) : null}

          <form className="catalog-search scanner-member-search" onSubmit={onSearchMembers}>
            <FormField
              label="Find member"
              value={memberSearch}
              onChange={(event) => setMemberSearch(event.target.value)}
              placeholder="Name, email, phone or member code"
            />
            <button
              type="submit"
              className="button button--ghost button--small"
              disabled={memberSearching}
            >
              {memberSearching ? 'Searching…' : 'Search'}
            </button>
          </form>

          {memberResults.length > 0 ? (
            <ul className="scanner-members">
              {memberResults.map((member) => (
                <li key={member.id}>
                  <button type="button" onClick={() => selectMember(member)}>
                    <strong>{member.user?.fullName ?? member.memberCode}</strong>
                    <span className="cell-muted">
                      {member.memberCode} · {member.branch?.name ?? 'No branch'}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}

          {manualMember ? (
            <div className="detail-note">
              <span>Selected member</span>
              <strong>{manualMember.user?.fullName ?? manualMember.memberCode}</strong>
              <span className="cell-muted">
                {manualMember.memberCode} · {manualMember.branch?.name ?? 'No branch'}
              </span>
            </div>
          ) : null}

          <form className="form-grid scanner-manual-form" onSubmit={onManualCheckIn}>
            <SelectField
              label="Branch"
              value={manualBranchId}
              onChange={(event) => setManualBranchId(event.target.value)}
            >
              <option value="">Member's branch</option>
              {branches.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.name}
                </option>
              ))}
            </SelectField>
            <FormField
              label="Check-in time"
              type="datetime-local"
              step="1"
              value={manualCheckInAt}
              onChange={(event) => setManualCheckInAt(event.target.value)}
              hint="Leave blank to use the current time."
            />
            <TextAreaField
              label="Notes"
              value={manualNotes}
              onChange={(event) => setManualNotes(event.target.value)}
              rows={2}
              placeholder="Optional reason for manual entry"
            />
            <div className="form-actions form-field--wide">
              <button
                type="submit"
                className="button button--small"
                disabled={manualBusy || !manualMember}
              >
                {manualBusy ? 'Recording…' : 'Record check-in'}
              </button>
            </div>
          </form>

          {manualResult ? <AttendanceResult attendance={manualResult} /> : null}
        </Panel>
      </div>
    </section>
  );
}
