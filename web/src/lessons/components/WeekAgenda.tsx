import type { LessonListItem } from '../../api/lessons'
import { LESSON_STATUS_META, addDays, formatShortDate, formatTimeRange, minutesOf } from '../lesson-format'

const FIRST_HOUR = 7
const LAST_HOUR = 23
const HOUR_PX = 56
const DAYS = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado']

const TONE_CLASS: Record<string, string> = {
  SCHEDULED: 'border-border bg-surface-muted text-text',
  TAUGHT: 'border-success/40 bg-success-bg text-success',
  CANCELED: 'border-danger/40 bg-danger-bg text-danger line-through decoration-1',
}

/** Modo "Agenda" do Cronograma (spec 05 §5.5.2, modelo "Mapa Acadêmico"): grade 07h–23h da semana. */
export function WeekAgenda({ weekStart, lessons, onSelect }: { weekStart: string; lessons: LessonListItem[]; onSelect(lesson: LessonListItem): void }) {
  const days = DAYS.map((label, index) => ({ label, date: addDays(weekStart, index) }))
  const hours = Array.from({ length: LAST_HOUR - FIRST_HOUR }, (_, i) => FIRST_HOUR + i)
  const height = (LAST_HOUR - FIRST_HOUR) * HOUR_PX

  return (
    <div className="overflow-x-auto rounded-card border border-border">
      <div className="grid min-w-[56rem]" style={{ gridTemplateColumns: `4rem repeat(${days.length}, minmax(0, 1fr))` }}>
        <div className="border-b border-border bg-surface-muted" />
        {days.map((d) => (
          <div key={d.date} className="border-b border-l border-border bg-surface-muted px-2 py-2 text-center">
            <p className="text-label font-semibold">{d.label}</p>
            <p className="text-caption text-text-muted">{formatShortDate(d.date)}</p>
          </div>
        ))}

        <div className="relative" style={{ height }}>
          {hours.map((h) => (
            <span key={h} className={`absolute right-2 text-caption text-text-muted ${h === FIRST_HOUR ? '' : '-translate-y-1/2'}`} style={{ top: (h - FIRST_HOUR) * HOUR_PX }}>
              {String(h).padStart(2, '0')}h
            </span>
          ))}
        </div>

        {days.map((d) => {
          const dayLessons = lessons.filter((l) => l.scheduledFor === d.date)
          return (
            <div key={d.date} className="relative border-l border-border" style={{ height }} aria-label={`${d.label}, ${formatShortDate(d.date)}`} role="group">
              {hours.map((h) => (
                <div key={h} className="absolute inset-x-0 border-t border-border/60" style={{ top: (h - FIRST_HOUR) * HOUR_PX }} />
              ))}
              {dayLessons.map((lesson) => {
                const start = Math.max(minutesOf(lesson.startTime), FIRST_HOUR * 60)
                const end = Math.min(minutesOf(lesson.endTime), LAST_HOUR * 60)
                const top = ((start - FIRST_HOUR * 60) / 60) * HOUR_PX
                const blockHeight = Math.max(((end - start) / 60) * HOUR_PX, 28)
                return (
                  <button
                    key={lesson.lessonId}
                    type="button"
                    onClick={() => onSelect(lesson)}
                    className={`absolute inset-x-1 overflow-hidden rounded-control border px-2 py-1 text-left text-caption hover:shadow-subtle focus-visible:z-10 ${TONE_CLASS[lesson.status]}`}
                    style={{ top, height: blockHeight }}
                    aria-label={`${lesson.subjectName ?? 'Aula'}, ${formatTimeRange(lesson.startTime, lesson.endTime)}, ${LESSON_STATUS_META[lesson.status].label}`}
                  >
                    <span className="block truncate font-semibold">{lesson.subjectName ?? 'Aula'}</span>
                    <span className="block truncate">{formatTimeRange(lesson.startTime, lesson.endTime)}</span>
                    <span className="block truncate">{lesson.room ?? 'Sala a definir'}</span>
                  </button>
                )
              })}
            </div>
          )
        })}
      </div>
    </div>
  )
}
