"use client"

import { useForm, useStore } from "@tanstack/react-form"
import { se } from "date-fns/locale"
import { ArrowRight, Loader2, X } from "lucide-react"
import { useTranslations } from "next-intl"
import posthog from "posthog-js"
import {
  type FormEvent,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import {
  ErrorSummary,
  type ErrorSummaryItem,
} from "@/components/ui/error-summary"
import { useRouter } from "@/i18n/navigation"
import { getFormValidationIssues } from "@/lib/form-validation-errors"
import type { CresatBooking } from "@/lib/integrations/crescat/calendar"
import {
  type ClosedDate,
  hasOpeningHoursRows,
  isoDate,
  isSlotAllowedForCombinedHours,
  type OpeningHours,
  type VacationMode,
} from "@/lib/opening-hours"
import { requestExceptionFeedback } from "@/lib/posthog/exception-feedback"
import { captureInvalidFormSubmission } from "@/lib/posthog/form-validation"
import {
  GENERIC_SUBMIT_ERROR,
  isStaleDeploymentError,
  STALE_DEPLOYMENT_ERROR,
} from "@/lib/submission-messages"
import { useCurrentTime } from "@/lib/use-current-time"
import { useFormErrors } from "@/lib/use-form-errors"
import { fetchBookableRoomsForBooker } from "../actions/bookable-rooms"
import { fetchRoomAvailability } from "../actions/room-availability"
import { submitRoomBooking } from "../actions/submit-room-booking"
import {
  availabilityWindow,
  durationHoursBetween,
  findRoomConflicts,
  occupiedMinuteRanges,
} from "../domain/availability"
import {
  type BookingFormState,
  bookingFormSchema,
} from "../domain/bookingFormSchema"
import { allowsMultiDay, initialBookingState } from "../domain/formState"
import { paidAddOnLines } from "../domain/pricing"
import type { BookingRoom } from "../types"
import { BookingFormBookerTypeSection } from "./BookingFormBookerTypeSection"
import { BookingFormCateringBarSection } from "./BookingFormCateringBarSection"
import { BookingFormContactSection } from "./BookingFormContactSection"
import { BookingFormEventDetailsSection } from "./BookingFormEventDetailsSection"
import { BookingFormNeedsSection } from "./BookingFormNeedsSection"
import { BookingFormOrderSummary } from "./BookingFormOrderSummary"
import { BookingFormScheduleSection } from "./BookingFormScheduleSection"
import { BookingFormTermsSection } from "./BookingFormTermsSection"
import { BookingFormTicketSection } from "./BookingFormTicketSection"
import { BookingPromotionSection } from "./BookingPromotionSection"
import { BookingFormContext } from "./bookingFormContext"

export type BookingFormValues = BookingFormState

const TIVOLI_CRESCAT_ROOM_ID = 95

function saveBookingDraft(values: BookingFormValues) {
  localStorage.setItem(
    "bookingData",
    JSON.stringify({ ...values, acceptTerms: false }),
  )
}

interface BookingFormProps {
  initialRooms: BookingRoom[]
  initialRoomId?: number
  /** Date and times chosen on the room page's availability picker. */
  initialSchedule?: { startDate: string; startTime: string; endTime: string }
  /** House-level booking window (Sanity "Huset kan bookes"). Bookable slots
   * are the intersection of this window and each selected room's own hours. */
  bookableHours: OpeningHours | null
  closedDates: ClosedDate[]
  vacationMode?: VacationMode | null
  rentalTermsContent: string | null
  cancellationTermsContent: string | null
  initialNow: string
}

export function BookingForm({
  initialRooms,
  initialRoomId,
  initialSchedule,
  bookableHours,
  closedDates,
  vacationMode,
  rentalTermsContent,
  cancellationTermsContent,
  initialNow,
}: BookingFormProps) {
  const t = useTranslations("RoomBooking")
  const router = useRouter()
  const uid = useId()
  const [rooms, setRooms] = useState<BookingRoom[]>(initialRooms)
  const [honeypot, setHoneypot] = useState("")
  const [isClearing, setIsClearing] = useState(false)
  const [isConfirmingClear, setIsConfirmingClear] = useState(false)
  const bookingSubmissionIdRef = useRef<string | null>(null)
  const submissionAttemptRef = useRef(0)
  const hasHydratedDraftRef = useRef(false)
  const honeypotId = `${uid}-hp`
  const [bookings, setBookings] = useState<CresatBooking[]>([])
  const today = isoDate(useCurrentTime(initialNow))
  const defaultValues = useMemo(
    () =>
      ({
        ...initialBookingState,
        ticketTypes: initialBookingState.ticketTypes.map(ticket => ({
          ...ticket,
          name: t("ticket.regularDefault"),
        })),
        selectedRoomIds:
          initialRoomId != null &&
          initialRooms.some(r => r.crescatRoomId === initialRoomId)
            ? [initialRoomId]
            : [],
        ...initialSchedule,
      }) as BookingFormValues,
    [initialRoomId, initialRooms, initialSchedule, t],
  )
  const fieldIds = {
    studentOrgName: `${uid}-studentOrg`,
    startDate: `${uid}-startDate`,
    doorsClose: `${uid}-doors-close`,
    doorsTime: `${uid}-doorsTime-0`,
    eventName: `${uid}-eventName`,
    audienceCount: `${uid}-audience`,
    tickets: `${uid}-tickets`,
    furniture: `${uid}-furniture`,
    contactName: `${uid}-contactName`,
    contactEmail: `${uid}-contactEmail`,
    contactPhone: `${uid}-contactPhone`,
    invoiceAddress: `${uid}-invoiceAddress`,
    orgNumber: `${uid}-orgNumber`,
    acceptTerms: `${uid}-acceptTerms`,
    promote: `${uid}-promote`,
  }
  const form = useForm({
    defaultValues,
    listeners: {
      onChange: ({ formApi }) => {
        if (hasHydratedDraftRef.current) saveBookingDraft(formApi.state.values)
      },
    },
    validators: {
      onChange: bookingFormSchema,
      onSubmit: bookingFormSchema,
    },
    onSubmitInvalid: ({ formApi }) => {
      captureInvalidFormSubmission(
        "room_booking",
        formApi.state.errorMap.onChange,
        formApi.state.errorMap.onSubmit,
      )
    },
    onSubmit: async ({ value, formApi }) => {
      bookingSubmissionIdRef.current ??= crypto.randomUUID()
      submissionAttemptRef.current += 1
      const result = await submitRoomBooking({
        ...value,
        honeypot,
        bookingSubmissionId: bookingSubmissionIdRef.current,
        submissionAttempt: submissionAttemptRef.current,
      })
      if (!result.ok) {
        formApi.setErrorMap({ onServer: result.error as never })
        requestExceptionFeedback("room_booking")
        throw new Error(result.error)
      }
      localStorage.removeItem("bookingData")
      if (honeypot.trim()) return

      try {
        posthog.capture("room_booking_submitted", {
          bar_kvarteret: value.barKvarteret,
          booking_submission_id: bookingSubmissionIdRef.current,
          booker_type: value.bookerType,
          crescat_http_status: result.value,
          end_date: value.endDate || value.startDate,
          end_time: value.endTime,
          free_or_paid: value.freeOrPaid,
          open_or_closed: value.openOrClosed,
          paid_addons: paidAddOnLines(value).map(line => line.label),
          promote: value.promote === "ja",
          room_id: value.selectedRoomIds[0],
          room_ids: value.selectedRoomIds,
          start_date: value.startDate,
          start_time: value.startTime,
          submission_attempt: submissionAttemptRef.current,
        })
      } catch {
        // A successful Crescat booking must not become a visible failure if
        // client analytics is unavailable.
      }
      router.replace("/sporsmal-booking?submitted=1")
    },
  })
  const values = useStore(form.store, state => state.values)

  useEffect(() => {
    const savedDraft = localStorage.getItem("bookingData")

    if (!savedDraft) {
      hasHydratedDraftRef.current = true
      saveBookingDraft(defaultValues)
      return
    }

    try {
      const parsedDraft = JSON.parse(savedDraft)
      const restoredValues = {
        ...defaultValues,
        ...parsedDraft,
        ...(initialSchedule && {
          ...initialSchedule,
          selectedRoomIds: defaultValues.selectedRoomIds,
        }),
        acceptTerms: false,
      }

      form.reset(restoredValues, { keepDefaultValues: true })
      hasHydratedDraftRef.current = true
      saveBookingDraft(restoredValues)
    } catch {
      localStorage.removeItem("bookingData")
      hasHydratedDraftRef.current = true
    }
  }, [form])

  const isSubmitting = useStore(form.store, state => state.isSubmitting)
  const isSubmitSuccessful = useStore(
    form.store,
    state => state.isSubmitSuccessful,
  )
  const errorMap = useStore(form.store, state => state.errorMap)
  const submitError =
    typeof errorMap.onServer === "string" ? errorMap.onServer : undefined
  const bookerType = values.bookerType

  const selectedRooms = rooms.filter(room =>
    values.selectedRoomIds.includes(room.crescatRoomId),
  )

  useEffect(() => {
    let active = true
    fetchBookableRoomsForBooker(bookerType).then(next => {
      if (!active) return
      setRooms(next)
      const nextIds = new Set(next.map(r => r.crescatRoomId))
      const stillOffered = form.state.values.selectedRoomIds.filter(id =>
        nextIds.has(id),
      )
      form.setFieldValue(
        "selectedRoomIds",
        stillOffered.length ? stillOffered : [],
      )
    })
    if (!allowsMultiDay(bookerType) && form.state.values.endDate) {
      form.setFieldValue("endDate", "")
      form.setFieldValue("doorsTimes", [])
      form.setFieldValue("estimatedEndTimes", [])
    }
    return () => {
      active = false
    }
  }, [bookerType])

  const [visibleMonth, setVisibleMonth] = useState(`${today.slice(0, 7)}-01`)
  const { start: availabilityStart, end: availabilityEnd } = availabilityWindow(
    visibleMonth,
    values.startDate,
    values.endDate,
  )

  useEffect(() => {
    let active = true
    fetchRoomAvailability(bookerType, availabilityStart, availabilityEnd).then(
      result => {
        if (active) setBookings(result)
      },
    )
    return () => {
      active = false
    }
  }, [bookerType, availabilityStart, availabilityEnd])

  const selectedRoomIds = values.selectedRoomIds
  const primaryRoom = selectedRooms[0]

  const roomOccupancy = new Map<number, string[]>()
  if (values.startDate && values.startTime && values.endTime) {
    for (const room of rooms) {
      const conflicts = findRoomConflicts(
        bookings,
        room.crescatRoomId,
        values.startDate,
        values.startTime,
        values.endDate || values.startDate,
        values.endTime,
      )
      if (conflicts.length > 0) roomOccupancy.set(room.crescatRoomId, conflicts)
    }
  }

  const hasConflict =
    !!values.startDate &&
    selectedRoomIds.some((id: number) => roomOccupancy.has(id))

  // A room the visitor arrived for (room page link) stays the reference for
  // free/busy stretches even while it is deselected because it is occupied.
  const availabilityRoomIds =
    selectedRoomIds.length === 0 &&
    initialRoomId != null &&
    rooms.some(room => room.crescatRoomId === initialRoomId)
      ? [initialRoomId]
      : selectedRoomIds

  const occupiedRanges = occupiedMinuteRanges(
    bookings,
    availabilityRoomIds,
    values.startDate,
    values.endDate,
  )

  const slotWithinHours = (() => {
    const hasConfiguredHours =
      hasOpeningHoursRows(bookableHours) ||
      hasOpeningHoursRows(primaryRoom?.openingHours ?? null)
    if (
      !hasConfiguredHours ||
      !values.startDate ||
      !values.startTime ||
      !values.endTime
    ) {
      return !hasConfiguredHours
    }
    return isSlotAllowedForCombinedHours(
      values.startDate,
      values.startTime,
      durationHoursBetween(values.startTime, values.endTime),
      bookableHours,
      primaryRoom?.openingHours ?? null,
      closedDates,
      vacationMode,
    )
  })()

  const schemaIssues = getFormValidationIssues(
    errorMap.onChange,
    errorMap.onSubmit,
  )
  const validationErrors = [
    ...schemaIssues.map(issue => ({
      fieldId: bookingFieldId(issue.path, fieldIds),
      message: translateValidationMessage(issue.message, t),
    })),
    ...getBookingAvailabilityErrors({
      hasConflict,
      slotWithinHours,
      startDate: values.startDate,
      startDateId: fieldIds.startDate,
      translate: t,
    }),
  ]
  const { visibleErrors, markSubmitAttempt, errorFor } =
    useFormErrors(validationErrors)

  const hasStartedRef = useRef(false)
  const markStarted = () => {
    if (hasStartedRef.current) return
    hasStartedRef.current = true
    posthog.capture("room_booking_started", {
      room_ids: selectedRoomIds,
    })
  }

  if (isSubmitSuccessful) return null

  const hasTivoli = selectedRoomIds.includes(TIVOLI_CRESCAT_ROOM_ID)

  // const saveBookingData = () => {
  //   sessionStorage.setItem("bookingData", JSON.stringify(values))
  // }

  return (
    <BookingFormContext.Provider value={form}>
      <div className="grid items-start gap-10 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <form
          className="min-w-0 space-y-14"
          noValidate
          onFocusCapture={markStarted}
          onSubmit={(e: FormEvent) => {
            e.preventDefault()
            markSubmitAttempt()
            form.setErrorMap({ onServer: undefined })
            if (hasConflict || (!slotWithinHours && values.startDate)) {
              try {
                posthog.capture("room_booking_rejected", {
                  booker_type: values.bookerType,
                  end_date: values.endDate || values.startDate,
                  end_time: values.endTime,
                  failure_reason: hasConflict
                    ? "calendar_conflict"
                    : "opening_hours",
                  form_id: "room_booking",
                  room_ids: selectedRoomIds,
                  source: "client_precheck",
                  start_date: values.startDate,
                  start_time: values.startTime,
                })
              } catch {
                // Availability feedback must not depend on analytics.
              }
              return
            }
            void form.handleSubmit().catch((error: unknown) => {
              if (form.state.errorMap.onServer) return
              const staleDeployment = isStaleDeploymentError(error)
              form.setErrorMap({
                onServer: (staleDeployment
                  ? STALE_DEPLOYMENT_ERROR
                  : GENERIC_SUBMIT_ERROR) as never,
              })
              requestExceptionFeedback("room_booking")
              posthog.captureException(
                new Error("Unexpected room booking submission failure"),
                {
                  form_id: "room_booking",
                  validation_stage: "client",
                  failure_branch: staleDeployment
                    ? "stale_deployment"
                    : "unexpected_submission_failure",
                  rejection_message:
                    error instanceof Error ? error.message : String(error),
                  rejection_name:
                    error instanceof Error ? error.name : undefined,
                },
              )
            })
          }}
        >
          <BookingFormBookerTypeSection
            studentOrgNameError={errorFor(fieldIds.studentOrgName)}
            studentOrgNameId={fieldIds.studentOrgName}
          />
          <BookingFormScheduleSection
            initialRoomId={initialRoomId}
            rooms={rooms}
            roomOccupancy={roomOccupancy}
            occupiedRanges={occupiedRanges}
            calendarBookings={bookings.filter(booking =>
              availabilityRoomIds.includes(booking.resourceId),
            )}
            onVisibleMonthChange={setVisibleMonth}
            openingHours={bookableHours}
            today={today}
            closedDates={closedDates}
            vacationMode={vacationMode}
            startDateError={
              errorFor(fieldIds.startDate) ??
              errorFor(`${fieldIds.startDate}-time`)
            }
            startDateId={fieldIds.startDate}
          />
          {!hasConflict && (
            <>
              <BookingFormEventDetailsSection
                audienceCountError={errorFor(fieldIds.audienceCount)}
                audienceCountId={fieldIds.audienceCount}
                closedDates={closedDates}
                doorsCloseError={errorFor(fieldIds.doorsClose)}
                doorsCloseId={fieldIds.doorsClose}
                doorsTimeError={errorFor(fieldIds.doorsTime)}
                doorsTimeId={fieldIds.doorsTime}
                eventNameError={errorFor(fieldIds.eventName)}
                eventNameId={fieldIds.eventName}
                openingHours={bookableHours}
                roomOpeningHours={primaryRoom?.openingHours ?? null}
                vacationMode={vacationMode}
              />
              <BookingFormTicketSection
                ticketsError={errorFor(fieldIds.tickets)}
                ticketsId={fieldIds.tickets}
              />
              <BookingFormContactSection
                contactEmailError={errorFor(fieldIds.contactEmail)}
                contactEmailId={fieldIds.contactEmail}
                contactNameError={errorFor(fieldIds.contactName)}
                contactNameId={fieldIds.contactName}
                contactPhoneError={errorFor(fieldIds.contactPhone)}
                contactPhoneId={fieldIds.contactPhone}
                invoiceAddressError={errorFor(fieldIds.invoiceAddress)}
                invoiceAddressId={fieldIds.invoiceAddress}
                orgNumberError={errorFor(fieldIds.orgNumber)}
                orgNumberId={fieldIds.orgNumber}
              />
              <BookingFormNeedsSection
                furnitureError={errorFor(fieldIds.furniture)}
                furnitureId={fieldIds.furniture}
                selectedRoomCrescatId={
                  hasTivoli ? 95 : (selectedRoomIds[0] ?? 0)
                }
              />
              <BookingFormCateringBarSection />
              <BookingPromotionSection
                error={errorFor(fieldIds.promote)}
                errorId={fieldIds.promote}
              />
              <BookingFormTermsSection
                acceptTermsError={errorFor(fieldIds.acceptTerms)}
                acceptTermsId={fieldIds.acceptTerms}
                cancellationTermsContent={cancellationTermsContent}
                rentalTermsContent={rentalTermsContent}
              />

              {/* Honeypot */}
              <input
                aria-hidden="true"
                autoComplete="off"
                className="absolute opacity-0 pointer-events-none h-0 w-0"
                id={honeypotId}
                name="honeypot"
                onChange={e => setHoneypot(e.target.value)}
                tabIndex={-1}
                type="text"
                value={honeypot}
              />

              <section className="space-y-4 border-t-2 border-border pt-8">
                {!slotWithinHours && values.startDate && (
                  <Alert className="max-w-3xl" variant="destructive">
                    <AlertTitle>{t("form.outsideHours")}</AlertTitle>
                    <AlertDescription>
                      {t("form.outsideHoursDescription")}
                    </AlertDescription>
                  </Alert>
                )}
                <Button
                  className="w-full sm:w-auto"
                  disabled={isSubmitting}
                  size="lg"
                  type="submit"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 aria-hidden className="animate-spin" />
                      {t("form.submitting")}
                    </>
                  ) : (
                    <>
                      <ArrowRight aria-hidden />
                      {t("form.submit")}
                    </>
                  )}
                </Button>
                {visibleErrors.length > 0 && (
                  <ErrorSummary
                    className="max-w-3xl"
                    errors={visibleErrors}
                    title={t("form.validationSummaryTitle")}
                  />
                )}
                {submitError && (
                  <Alert className="max-w-3xl" variant="destructive">
                    <X
                      aria-hidden
                      className="mt-0.5 size-4 shrink-0 text-destructive"
                    />
                    <AlertTitle>{t("form.genericErrorTitle")}</AlertTitle>
                    <AlertDescription>{String(submitError)}</AlertDescription>
                  </Alert>
                )}
              </section>
            </>
          )}
        </form>

        <div className="space-y-6 lg:sticky lg:top-24 lg:max-h-[calc(100vh-7rem)] lg:overflow-y-auto">
          <form.Subscribe selector={s => s.values}>
            {values => (
              <BookingFormOrderSummary
                closedDates={closedDates}
                openingHours={bookableHours}
                vacationMode={vacationMode}
                rooms={rooms}
                selectedRoomIds={values.selectedRoomIds}
                state={values}
              />
            )}
          </form.Subscribe>
          {isConfirmingClear && !isClearing ? (
            <div className="space-y-3" role="alertdialog">
              <p className="text-sm text-foreground">
                {t("form.clearConfirm")}
              </p>
              <div className="flex gap-2">
                <Button
                  onClick={() => {
                    setIsConfirmingClear(false)
                    setIsClearing(true)
                    window.setTimeout(() => {
                      localStorage.removeItem("bookingData")
                      form.reset()
                      setIsClearing(false)
                    }, 500)
                  }}
                  size="sm"
                  type="button"
                >
                  {t("form.clearYes")}
                </Button>
                <Button
                  onClick={() => setIsConfirmingClear(false)}
                  size="sm"
                  type="button"
                  variant="neutral"
                >
                  {t("form.clearNo")}
                </Button>
              </div>
            </div>
          ) : (
            <Button
              className="w-full"
              disabled={isClearing}
              onClick={() => setIsConfirmingClear(true)}
              size="sm"
              type="button"
            >
              {isClearing ? t("form.cleared") : t("form.clear")}
            </Button>
          )}
        </div>
      </div>
    </BookingFormContext.Provider>
  )
}

function bookingFieldId(
  path: string,
  fieldIds: Record<string, string>,
): string {
  if (
    path === "selectedRoomIds" ||
    path === "startDate" ||
    path === "endDate" ||
    path === "startTime" ||
    path === "endTime"
  ) {
    return path === "startTime" || path === "endTime"
      ? `${fieldIds.startDate}-time`
      : fieldIds.startDate
  }
  if (path.startsWith("estimatedEndTimes")) return fieldIds.doorsClose
  if (path.startsWith("doorsTimes")) return fieldIds.doorsTime
  if (path === "studentOrgName") return fieldIds.studentOrgName
  if (path === "eventName") return fieldIds.eventName
  if (path === "audienceCount") return fieldIds.audienceCount
  if (path === "ticketTypes" || path.startsWith("ticketTypes[")) {
    return fieldIds.tickets
  }
  if (path === "furniture") return fieldIds.furniture
  if (path === "contactName") return fieldIds.contactName
  if (path === "contactEmail") return fieldIds.contactEmail
  if (path === "contactPhone") return fieldIds.contactPhone
  if (path === "invoiceAddress") return fieldIds.invoiceAddress
  if (path === "orgNumber") return fieldIds.orgNumber
  if (path === "acceptTerms") return fieldIds.acceptTerms
  if (path === "promote") return fieldIds.promote
  return fieldIds.startDate
}

function getBookingAvailabilityErrors({
  hasConflict,
  slotWithinHours,
  startDate,
  startDateId,
  translate,
}: {
  hasConflict: boolean
  slotWithinHours: boolean
  startDate: string
  startDateId: string
  translate: ReturnType<typeof useTranslations<"RoomBooking">>
}): ErrorSummaryItem[] {
  const errors: ErrorSummaryItem[] = []
  if (hasConflict) {
    errors.push({
      fieldId: `${startDateId}-time`,
      message: translate("validation.availabilityConflict"),
    })
  }
  if (!slotWithinHours && startDate) {
    errors.push({
      fieldId: `${startDateId}-time`,
      message: translate("validation.outsideOpeningHours"),
    })
  }
  return errors
}

function translateValidationMessage(
  message: string,
  t: ReturnType<typeof useTranslations<"RoomBooking">>,
): string {
  return message.startsWith("validation.") && t.has(message)
    ? t(message)
    : message
}
