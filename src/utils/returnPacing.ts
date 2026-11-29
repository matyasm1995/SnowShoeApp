export interface ReturnProgressInput {
  trackingMode: 'elevation' | 'distance' | 'none';
  trailheadElevationM: number;
  summitElevationM: number | null;
  totalDistanceKm: number;
  turnaroundDistanceKm: number | null;
  turnaroundElevationM: number | null;
  currentDistanceKm: number;
  currentElevationM: number | null;
}

export interface ReturnProgressResult {
  progressPct: number;
  remainingDistanceKm: number | null;
  remainingDropM: number | null;
  turnaroundDistanceKm: number;
  turnaroundElevationM: number;
}

export interface ReturnEtaInput extends ReturnProgressInput {
  backAtParkingBeforeEndMinutes?: number;
  trailStartedAt: Date | null;
  returnStartedAt: Date;
  now: Date;
  tourEndMinutes: number | null;
}

export interface ReturnEtaEstimate {
  progressPct: number;
  remainingDistanceKm: number | null;
  remainingDropM: number | null;
  estimatedMinutesRemaining: number;
  estimatedArrivalTime: Date;
  targetBackAtParkingTime: Date | null;
  /** Positive = minutes early (buffer), negative = minutes late */
  bufferMinutes: number | null;
  status: 'on_time' | 'tight' | 'late' | 'arrived';
}

function clamp(min: number, max: number, value: number): number {
  return Math.min(max, Math.max(min, value));
}

export function calculateReturnProgress(input: ReturnProgressInput): ReturnProgressResult {
  const startEle = input.trailheadElevationM;
  const fallbackTopEle = input.summitElevationM ?? startEle + 100;
  const turnEle = Math.max(startEle + 20, input.turnaroundElevationM ?? fallbackTopEle);
  const turnKm = Math.max(0.1, input.turnaroundDistanceKm ?? input.totalDistanceKm);

  if (input.trackingMode === 'distance') {
    const remainingDistanceKm = Math.max(0, input.currentDistanceKm);
    const pct = Math.round(clamp(0, 100, ((turnKm - remainingDistanceKm) / turnKm) * 100));
    return {
      progressPct: pct,
      remainingDistanceKm,
      remainingDropM: null,
      turnaroundDistanceKm: turnKm,
      turnaroundElevationM: turnEle,
    };
  }

  const curEle = input.currentElevationM ?? turnEle;
  const remainingDropM = Math.max(0, Math.round(curEle - startEle));
  const pct = Math.round(clamp(0, 100, ((turnEle - curEle) / (turnEle - startEle)) * 100));

  return {
    progressPct: pct,
    remainingDistanceKm: null,
    remainingDropM,
    turnaroundDistanceKm: turnKm,
    turnaroundElevationM: turnEle,
  };
}

export function estimateReturnEta(input: ReturnEtaInput): ReturnEtaEstimate {
  const progress = calculateReturnProgress(input);
  const { progressPct, remainingDistanceKm, remainingDropM, turnaroundDistanceKm, turnaroundElevationM } =
    progress;

  const isArrived =
    progressPct >= 98 ||
    (input.trackingMode === 'elevation' && remainingDropM !== null && remainingDropM <= 10) ||
    (input.trackingMode === 'distance' && remainingDistanceKm !== null && remainingDistanceKm <= 0.1);

  let estimatedMinutesRemaining = 0;

  if (!isArrived) {
    const outboundElapsedMin = input.trailStartedAt
      ? Math.max(0, (input.returnStartedAt.getTime() - input.trailStartedAt.getTime()) / 60000)
      : 0;
    const returnElapsedMin = Math.max(
      0,
      (input.now.getTime() - input.returnStartedAt.getTime()) / 60000
    );

    let baselineTotalMin: number;
    if (input.trackingMode === 'distance') {
      const fallbackTotalMin = Math.max(5, (turnaroundDistanceKm / 12) * 60);
      baselineTotalMin =
        outboundElapsedMin >= 10
          ? Math.max(5, outboundElapsedMin * 0.8)
          : fallbackTotalMin;
    } else {
      const totalDropM = Math.max(20, turnaroundElevationM - input.trailheadElevationM);
      const fallbackTotalMin = Math.max(8, (totalDropM / 420) * 60);
      baselineTotalMin =
        outboundElapsedMin >= 15
          ? Math.max(8, outboundElapsedMin * 0.55)
          : fallbackTotalMin;
    }

    const baselineRemainingMin = baselineTotalMin * (1 - progressPct / 100);

    if (progressPct >= 15 && returnElapsedMin >= 3) {
      const liveRemainingMin = returnElapsedMin * ((100 - progressPct) / progressPct);
      const liveWeight = clamp(0.08, 0.75, (progressPct - 10) / 60);
      estimatedMinutesRemaining = Math.max(
        1,
        Math.round(baselineRemainingMin * (1 - liveWeight) + liveRemainingMin * liveWeight)
      );
    } else {
      estimatedMinutesRemaining = Math.max(1, Math.round(baselineRemainingMin));
    }
  }

  const estimatedArrivalTime = new Date(input.now.getTime() + estimatedMinutesRemaining * 60000);

  let targetBackAtParkingTime: Date | null = null;
  let bufferMinutes: number | null = null;

  if (input.tourEndMinutes !== null) {
    const targetMin = input.tourEndMinutes - (input.backAtParkingBeforeEndMinutes ?? 0);
    const targetDate = new Date(input.now);
    const clampedTargetMin = Math.max(0, targetMin);
    targetDate.setHours(Math.floor(clampedTargetMin / 60), clampedTargetMin % 60, 0, 0);
    targetBackAtParkingTime = targetDate;
    bufferMinutes = Math.round(
      (targetDate.getTime() - estimatedArrivalTime.getTime()) / 60000
    );
  }

  let status: ReturnEtaEstimate['status'] = 'on_time';
  if (isArrived) {
    status = 'arrived';
  } else if (bufferMinutes !== null) {
    if (bufferMinutes < 0) status = 'late';
    else if (bufferMinutes < 10) status = 'tight';
    else status = 'on_time';
  }

  return {
    progressPct,
    remainingDistanceKm,
    remainingDropM,
    estimatedMinutesRemaining,
    estimatedArrivalTime,
    targetBackAtParkingTime,
    bufferMinutes,
    status,
  };
}
