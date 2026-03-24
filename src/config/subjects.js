// ─── GATE CS Subject Configuration ──────────────────────────────────────────
// Defines all 12 subjects with question targets, model assignments, topics,
// and marks distribution per set.

/**
 * Subject generation order (fixed — never randomize)
 * GA → EngMaths → P&DS → Algorithms → OS → Networks →
 * DBMS → TOC → DiscMaths → COA → Compiler → Digital Logic
 */

export const SUBJECTS = [
  {
    code: 'GA',
    name: 'General Aptitude',
    model: 'gemini-2.5-flash-lite',
    questionsPerSet: 10,
    marksPerSet: 15,
    oneMarkCount: 5,
    twoMarkCount: 5,
    difficulty: { easy: 4, medium: 4, hard: 2 },
    questionTypes: { MCQ: 7, MSQ: 2, NAT: 1 },
    topics: [
      'Verbal Ability',
      'Numerical Ability',
      'Logical Reasoning',
      'Data Interpretation',
      'Spatial Aptitude'
    ]
  },
  {
    code: 'EngMaths',
    name: 'Engineering Mathematics',
    model: 'gemini-2.5-flash-lite',
    questionsPerSet: 8,
    marksPerSet: 13,
    oneMarkCount: 3,
    twoMarkCount: 5,
    difficulty: { easy: 2, medium: 4, hard: 2 },
    questionTypes: { MCQ: 4, MSQ: 2, NAT: 2 },
    topics: [
      'Linear Algebra',
      'Calculus',
      'Probability and Statistics',
      'Differential Equations',
      'Complex Analysis',
      'Numerical Methods',
      'Discrete Mathematics Basics',
      'Transform Theory'
    ]
  },
  {
    code: 'P&DS',
    name: 'Programming & Data Structures',
    model: 'gemini-2.5-flash',
    questionsPerSet: 8,
    marksPerSet: 13,
    oneMarkCount: 3,
    twoMarkCount: 5,
    difficulty: { easy: 2, medium: 4, hard: 2 },
    questionTypes: { MCQ: 4, MSQ: 2, NAT: 2 },
    topics: [
      'C Programming Basics',
      'Pointers and Arrays',
      'Recursion',
      'Linked Lists',
      'Stacks and Queues',
      'Binary Trees',
      'Binary Search Trees',
      'Heaps',
      'Hashing',
      'Graphs (BFS, DFS)'
    ]
  },
  {
    code: 'Algorithms',
    name: 'Algorithms',
    model: 'gemini-2.5-flash',
    questionsPerSet: 5,
    marksPerSet: 8.5,
    oneMarkCount: 2,
    twoMarkCount: 3,
    difficulty: { easy: 1, medium: 2, hard: 2 },
    questionTypes: { MCQ: 3, MSQ: 1, NAT: 1 },
    topics: [
      'Asymptotic Analysis',
      'Sorting Algorithms',
      'Searching Algorithms',
      'Divide and Conquer',
      'Greedy Algorithms',
      'Dynamic Programming',
      'Graph Algorithms',
      'Minimum Spanning Trees',
      'Shortest Paths',
      'NP-Completeness'
    ]
  },
  {
    code: 'OS',
    name: 'Operating Systems',
    model: 'gemini-2.5-flash',
    questionsPerSet: 5,
    marksPerSet: 8.3,
    oneMarkCount: 2,
    twoMarkCount: 3,
    difficulty: { easy: 1, medium: 2, hard: 2 },
    questionTypes: { MCQ: 3, MSQ: 1, NAT: 1 },
    topics: [
      'Process Management',
      'CPU Scheduling',
      'Process Synchronization',
      'Deadlocks',
      'Memory Management',
      'Virtual Memory',
      'File Systems',
      'I/O Systems',
      'Disk Scheduling'
    ]
  },
  {
    code: 'Networks',
    name: 'Computer Networks',
    model: 'gemini-2.5-flash',
    questionsPerSet: 5,
    marksPerSet: 8,
    oneMarkCount: 2,
    twoMarkCount: 3,
    difficulty: { easy: 1, medium: 2, hard: 2 },
    questionTypes: { MCQ: 3, MSQ: 1, NAT: 1 },
    topics: [
      'OSI and TCP/IP Models',
      'Data Link Layer Protocols',
      'Sliding Window Protocols',
      'IP Addressing and Subnetting',
      'Routing Algorithms',
      'TCP and UDP',
      'Flow and Congestion Control',
      'Application Layer Protocols',
      'Network Security Basics'
    ]
  },
  {
    code: 'DBMS',
    name: 'Database Management Systems',
    model: 'gemini-2.5-flash-lite',
    questionsPerSet: 4,
    marksPerSet: 7,
    oneMarkCount: 1,
    twoMarkCount: 3,
    difficulty: { easy: 1, medium: 2, hard: 1 },
    questionTypes: { MCQ: 2, MSQ: 1, NAT: 1 },
    topics: [
      'ER Model',
      'Relational Algebra',
      'SQL',
      'Normalization',
      'Transactions and Concurrency Control',
      'Indexing and B-Trees',
      'File Organization'
    ]
  },
  {
    code: 'TOC',
    name: 'Theory of Computation',
    model: 'gemini-2.5-flash',
    questionsPerSet: 4,
    marksPerSet: 7,
    oneMarkCount: 1,
    twoMarkCount: 3,
    difficulty: { easy: 1, medium: 1, hard: 2 },
    questionTypes: { MCQ: 2, MSQ: 1, NAT: 1 },
    topics: [
      'Regular Languages and Finite Automata',
      'DFA and NFA',
      'Regular Expressions',
      'Context-Free Grammars',
      'Pushdown Automata',
      'Turing Machines',
      'Decidability',
      'Rice\'s Theorem'
    ]
  },
  {
    code: 'DiscMaths',
    name: 'Discrete Mathematics',
    model: 'gemini-2.5-flash',
    questionsPerSet: 4,
    marksPerSet: 6.5,
    oneMarkCount: 1,
    twoMarkCount: 3,
    difficulty: { easy: 1, medium: 2, hard: 1 },
    questionTypes: { MCQ: 2, MSQ: 1, NAT: 1 },
    topics: [
      'Propositional and First Order Logic',
      'Sets and Relations',
      'Functions',
      'Combinatorics',
      'Graph Theory',
      'Group Theory',
      'Lattices and Boolean Algebra'
    ]
  },
  {
    code: 'COA',
    name: 'Computer Organisation & Architecture',
    model: 'gemini-2.5-flash-lite',
    questionsPerSet: 4,
    marksPerSet: 6,
    oneMarkCount: 2,
    twoMarkCount: 2,
    difficulty: { easy: 1, medium: 2, hard: 1 },
    questionTypes: { MCQ: 2, MSQ: 1, NAT: 1 },
    topics: [
      'Number Representation',
      'Machine Instructions',
      'Addressing Modes',
      'ALU and Data Path Design',
      'CPU Control Design',
      'Pipelining',
      'Memory Hierarchy',
      'Cache Memory',
      'I/O Interface'
    ]
  },
  {
    code: 'Compiler',
    name: 'Compiler Design',
    model: 'gemini-2.5-flash',
    questionsPerSet: 4,
    marksPerSet: 5.5,
    oneMarkCount: 2,
    twoMarkCount: 2,
    difficulty: { easy: 1, medium: 2, hard: 1 },
    questionTypes: { MCQ: 2, MSQ: 1, NAT: 1 },
    topics: [
      'Lexical Analysis',
      'Parsing (LL, LR, SLR, LALR)',
      'Syntax Directed Translation',
      'Intermediate Code Generation',
      'Runtime Environments',
      'Code Optimization',
      'Code Generation'
    ]
  },
  {
    code: 'DigitalLogic',
    name: 'Digital Logic',
    model: 'gemini-2.5-flash',
    questionsPerSet: 4,
    marksPerSet: 5.5,
    oneMarkCount: 2,
    twoMarkCount: 2,
    difficulty: { easy: 1, medium: 2, hard: 1 },
    questionTypes: { MCQ: 2, MSQ: 1, NAT: 1 },
    topics: [
      'Boolean Algebra',
      'Logic Gates',
      'Combinational Circuits',
      'Minimization (K-Maps)',
      'Number Systems and Conversions',
      'Sequential Circuits',
      'Flip-Flops',
      'Counters and Registers'
    ]
  }
];

/**
 * Fixed generation order (index-based)
 */
export const GENERATION_ORDER = SUBJECTS.map(s => s.code);

/**
 * Get subject config by code
 */
export function getSubjectByCode(code) {
  return SUBJECTS.find(s => s.code === code);
}

/**
 * Total questions per set
 */
export const TOTAL_QUESTIONS_PER_SET = SUBJECTS.reduce((sum, s) => sum + s.questionsPerSet, 0); // 65

/**
 * Total marks per set
 */
export const TOTAL_MARKS_PER_SET = 100;

/**
 * Subjects that support diagrams
 */
export const DIAGRAM_SUBJECTS = {
  'DigitalLogic': { type: 'svg', description: 'Gates, K-maps, circuits' },
  'TOC':          { type: 'mermaid', description: 'DFA, NFA, PDA state diagrams' },
  'Algorithms':   { type: 'mermaid', description: 'Trees, graphs, sort steps' },
  'P&DS':         { type: 'mermaid', description: 'Trees, linked lists, heaps' },
  'Networks':     { type: 'mermaid', description: 'Topologies, packet flow' },
  'OS':           { type: 'mermaid', description: 'Process state diagrams' }
};

