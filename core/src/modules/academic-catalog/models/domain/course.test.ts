import { describe, expect, it } from 'vitest';
import { AcademicCatalogDomainError } from './academic-catalog-domain-error.js';
import { Course } from './course.js';

describe('Course domain (UT-CAT-01, UT-CAT-02)', () => {
  it('UT-CAT-01: creates an ACTIVE course, adds valid subjects, and calculates totalWorkloadHours', () => {
    const course = Course.create({
      name: 'Engenharia de Software',
      description: 'Curso focado em arquitetura e engenharia de sistemas.',
    });

    expect(course.status).toBe('ACTIVE');
    expect(course.totalWorkloadHours).toBe(0);
    expect(course.subjects).toHaveLength(0);

    const calc1 = course.addSubject({
      name: 'Cálculo I',
      workloadHours: 60,
      sortKey: 1,
    });
    const calc2 = course.addSubject({
      name: 'Cálculo II',
      workloadHours: 80,
      sortKey: 2,
      prerequisiteSubjectIds: [calc1.subjectId],
    });

    expect(course.subjects).toHaveLength(2);
    expect(course.totalWorkloadHours).toBe(140);
    expect(calc2.prerequisiteSubjectIds).toEqual([calc1.subjectId]);
  });

  it('UT-CAT-01: rejects duplicate subject names, invalid workload/sortKey, and cyclic or invalid prerequisites', () => {
    const course = Course.create({
      name: 'Análise e Desenvolvimento de Sistemas',
      description: null,
    });

    expect(() =>
      course.addSubject({
        name: 'Algoritmos',
        workloadHours: 0,
        sortKey: 1,
      }),
    ).toThrow(AcademicCatalogDomainError);

    expect(() =>
      course.addSubject({
        name: 'Algoritmos',
        workloadHours: 60,
        sortKey: 0,
      }),
    ).toThrow(AcademicCatalogDomainError);

    const subjA = course.addSubject({
      name: 'Algoritmos',
      workloadHours: 60,
      sortKey: 1,
    });

    expect(() =>
      course.addSubject({
        name: 'algoritmos',
        workloadHours: 60,
        sortKey: 1,
      }),
    ).toThrowError(expect.objectContaining({ code: 'ACADEMIC_CATALOG_DUPLICATE_SUBJECT_NAME' }));

    expect(() =>
      course.addSubject({
        name: 'Estruturas de Dados',
        workloadHours: 60,
        sortKey: 2,
        prerequisiteSubjectIds: ['0195a1b2-c3d4-7000-8000-000000000999'],
      }),
    ).toThrowError(expect.objectContaining({ code: 'ACADEMIC_CATALOG_INVALID_PREREQUISITES' }));

    const subjB = course.addSubject({
      name: 'Estruturas de Dados',
      workloadHours: 60,
      sortKey: 2,
      prerequisiteSubjectIds: [subjA.subjectId],
    });

    const subjC = course.addSubject({
      name: 'Grafos',
      workloadHours: 60,
      sortKey: 2,
      prerequisiteSubjectIds: [subjB.subjectId],
    });

    expect(() =>
      course.updateSubjectPrerequisites(subjA.subjectId, [subjC.subjectId]),
    ).toThrowError(expect.objectContaining({ code: 'ACADEMIC_CATALOG_CIRCULAR_PREREQUISITE' }));

    expect(course.totalWorkloadHours).toBe(180);
  });

  it('UT-CAT-02: prevents removing a subject required as prerequisite and recalculates workload on removal', () => {
    const course = Course.create({
      name: 'Ciência da Computação',
      description: null,
    });

    const base = course.addSubject({
      name: 'Lógica de Programação',
      workloadHours: 60,
      sortKey: 1,
    });
    const dependent = course.addSubject({
      name: 'Programação Orientada a Objetos',
      workloadHours: 80,
      sortKey: 2,
      prerequisiteSubjectIds: [base.subjectId],
    });

    expect(() => course.removeSubject(base.subjectId)).toThrowError(
      expect.objectContaining({ code: 'ACADEMIC_CATALOG_SUBJECT_IN_USE' }),
    );
    expect(course.totalWorkloadHours).toBe(140);

    course.removeSubject(dependent.subjectId);
    expect(course.totalWorkloadHours).toBe(60);

    course.removeSubject(base.subjectId);
    expect(course.totalWorkloadHours).toBe(0);
    expect(course.subjects).toHaveLength(0);
  });
});