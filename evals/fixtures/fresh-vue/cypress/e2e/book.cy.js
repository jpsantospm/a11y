describe('book a table', () => {
  it('guest can book a table', () => {
    cy.visit('/book');
    cy.get('#party-size').type('2');
    cy.contains('button', 'Book').click();
  });
});
