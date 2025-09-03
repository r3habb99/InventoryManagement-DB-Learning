"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable("distributed_locks", {
      lock_name: {
        type: Sequelize.STRING(100),
        primaryKey: true,
        allowNull: false,
      },
      lock_id: {
        type: Sequelize.STRING(200),
        allowNull: false,
      },
      expires_at: {
        type: Sequelize.DATE,
        allowNull: false,
      },
      created_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal("CURRENT_TIMESTAMP"),
      },
    });

    // Add index for cleanup operations
    await queryInterface.addIndex("distributed_locks", ["expires_at"], {
      name: "idx_distributed_locks_expires_at",
    });
  },

  async down(queryInterface, Sequelize) {
    await queryInterface.dropTable("distributed_locks");
  },
};
