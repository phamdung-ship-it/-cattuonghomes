import { fromMspdi, linkText, mspDays, trackOf } from './plan-io';

describe('MS Project XML', () => {
  it('reads a file as MS Project writes it: project summary, phases, SS lag, SNET, resources', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<Project xmlns="http://schemas.microsoft.com/project"><MinutesPerDay>480</MinutesPerDay>
<Tasks>
<Task><UID>0</UID><ID>0</ID><Name>Dự án</Name><OutlineLevel>0</OutlineLevel><Summary>1</Summary></Task>
<Task><UID>1</UID><ID>1</ID><Name>Thiết kế</Name><OutlineLevel>1</OutlineLevel><Summary>1</Summary></Task>
<Task><UID>2</UID><ID>2</ID><Name>TK cơ sở</Name><OutlineLevel>2</OutlineLevel><Start>2027-01-04T08:00:00</Start><Duration>PT80H0M0S</Duration><ConstraintType>0</ConstraintType></Task>
<Task><UID>3</UID><ID>3</ID><Name>TK kỹ thuật</Name><OutlineLevel>2</OutlineLevel><Duration>PT40H0M0S</Duration><ConstraintType>4</ConstraintType><ConstraintDate>2027-02-01T08:00:00</ConstraintDate>
  <PredecessorLink><PredecessorUID>2</PredecessorUID><Type>3</Type><LinkLag>9600</LinkLag><LagFormat>7</LagFormat></PredecessorLink></Task>
<Task><UID>4</UID><ID>4</ID><Name>Phần thân</Name><OutlineLevel>1</OutlineLevel><Summary>1</Summary></Task>
<Task><UID>5</UID><ID>5</ID><Name>Đổ bê tông sàn</Name><OutlineLevel>2</OutlineLevel><Duration>PT0H0M0S</Duration><Milestone>1</Milestone>
  <PredecessorLink><PredecessorUID>3</PredecessorUID></PredecessorLink></Task>
</Tasks>
<Resources><Resource><UID>1</UID><Name>Kỹ sư Giám sát hiện trường (2)</Name></Resource></Resources>
<Assignments><Assignment><UID>1</UID><TaskUID>5</TaskUID><ResourceUID>1</ResourceUID></Assignment></Assignments>
</Project>`;
    const lines = fromMspdi(xml);
    expect(lines.map((l) => [l.key, l.level, l.track, l.duration, l.constraintOn])).toEqual([
      ['2', 1, 'DESIGN', 10, '2027-01-04'],
      ['3', 1, 'DESIGN', 5, '2027-02-01'],
      ['4', 1, 'CONSTRUCTION', null, null],
      ['5', 2, 'CONSTRUCTION', 0, null],
    ]);
    expect(lines[1]!.links).toEqual([{ key: '2', type: 'SS', lag: 2 }]);
    expect(lines[3]).toMatchObject({ milestone: true, owner: 'Kỹ sư Giám sát hiện trường (2)', links: [{ key: '3', type: 'FS', lag: 0 }] });
  });

  it('reads durations and writes predecessors the MS Project way', () => {
    expect(mspDays('PT24H0M0S')).toBe(3);
    expect(mspDays('P2DT4H0M0S')).toBe(3);
    expect(mspDays('nonsense')).toBeNull();
    expect(linkText({ wbs: '1.2', type: 'FS', lag: 0 })).toBe('1.2');
    expect(linkText({ wbs: '1.3', type: 'SS', lag: 2 })).toBe('1.3SS+2');
    expect(linkText({ wbs: '2', type: 'FS', lag: -1 })).toBe('2FS-1');
    expect(trackOf(['Cấp sổ đỏ', 'Pháp lý'])).toBe('LEGAL');
  });
});
