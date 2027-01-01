import { personKey, postUnder, signatoryNamed } from './signatories.service.js';

const people = ['UFHMG. Enzo Example, HPhD. MD.', 'H.COL. Sam Lee, PhD', 'J. R. Jones', 'Lee'].map((name, i) => ({ id: String(i), name }));

describe('whose name is typed under a place to sign', () => {
  it('knows someone with or without their rank and letters', () => {
    expect(people.map(({ name }) => personKey(name))).toEqual(['enzo example', 'sam lee', 'j r jones', 'lee']);
    expect(signatoryNamed(['Dr. Enzo Example', 'President'], people)?.id).toBe('0');
    expect(signatoryNamed(['SAM LEE, PhD'], people)?.id).toBe('1');
  });

  it('never guesses between two, or from a single word', () => {
    expect(signatoryNamed(['Enzo Example and Sam Lee'], people)).toBeNull();
    expect(signatoryNamed(['Lee'], people)).toBeNull();
    expect(signatoryNamed(['Enzo Examples'], people)).toBeNull();
  });

  it('takes the post typed under the name for the record', () => {
    expect(postUnder(['Enzo Example', 'Chief Executive Officer', 'An Office'], people[0].name)).toBe('Chief Executive Officer');
    expect(postUnder(['Enzo Example', 'Signed on: 2 January 2027'], people[0].name)).toBeNull();
    expect(postUnder(['Somebody Else', 'Director'], people[0].name)).toBeNull();
  });
});
